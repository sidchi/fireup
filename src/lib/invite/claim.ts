/**
 * Accepting an invite, from the invitee's side. Two steps: `startClaim` records what they entered
 * and sends a code to each address; `completeClaim` checks the codes and, only when every address
 * is proven, creates the client. The link token is the credential for both.
 */
import { randomUUID } from "node:crypto";

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { ChannelType } from "@/generated/prisma/enums";
import { recordConsent } from "@/lib/consent";
import { consumeRateLimit } from "@/lib/rate-limit";

import { CODE_MAX_AGE_MS, CODE_MAX_ATTEMPTS, codeMatches, generateCode, hashCode } from "./code";
import { codeEmail, type Senders } from "./delivery";
import type { ClaimInput } from "./forms";
import { findOpenInvite, openInvite } from "./invites";
import { CONSENT_POLICY_VERSION } from "./policy";

/** Codes that can be sent: per destination, and per invite whatever the destinations. */
export const ADDRESS_SEND_LIMIT = { limit: 3, windowMs: 15 * 60 * 1000 } as const;
export const INVITE_SEND_LIMIT = { limit: 10, windowMs: 24 * 60 * 60 * 1000 } as const;

export type StartResult =
  | { status: "sent"; claimId: string }
  | { status: "invalid-link" | "rate-limited" | "send-failed" }
  | { status: "wrong-address" };

export async function startClaim(
  prisma: PrismaClient,
  { senders, secret }: { senders: Senders; secret: string },
  token: string,
  input: ClaimInput,
  now: Date = new Date(),
): Promise<StartResult> {
  const invite = await findOpenInvite(prisma, token, now);
  if (!invite) return { status: "invalid-link" };

  // A forwarded or leaked link is useless without control of an address the trainer invited.
  const invited = input.channels.some(
    ({ type, address }) => address === (type === "EMAIL" ? invite.email : invite.phone),
  );
  if (!invited) return { status: "wrong-address" };

  for (const { type, address } of input.channels) {
    const withinLimits =
      (await consumeRateLimit(
        prisma,
        { scope: "invite-code", subject: invite.id, ...INVITE_SEND_LIMIT },
        now,
      )) &&
      (await consumeRateLimit(
        prisma,
        { scope: `code-${type}`, subject: address, ...ADDRESS_SEND_LIMIT },
        now,
      ));
    if (!withinLimits) return { status: "rate-limited" };
  }

  const claimId = randomUUID();
  const codes = input.channels.map((channel) => ({ ...channel, code: generateCode() }));
  const stored = await prisma.$transaction(async (tx) => {
    const { count } = await tx.invite.updateMany({
      where: { id: invite.id, ...openInvite(now) },
      data: { claimId, claimName: input.name, claimTimeZone: input.timeZone },
    });
    if (count === 0) return false;
    await tx.inviteVerification.deleteMany({ where: { inviteId: invite.id } });
    await tx.inviteVerification.createMany({
      data: codes.map(({ type, address, consented, code }) => ({
        inviteId: invite.id,
        type,
        address,
        consented,
        codeHash: hashCode(secret, claimId, code),
        expiresAt: new Date(now.getTime() + CODE_MAX_AGE_MS),
      })),
    });
    return true;
  });
  if (!stored) return { status: "invalid-link" };

  try {
    for (const { type, address, code } of codes) {
      if (type === "EMAIL") await senders.mailer.send(codeEmail(address, code));
      else await senders.whatsApp.sendCode(address, code);
    }
  } catch (error) {
    // The class only: messages can carry addresses.
    console.error(`[invite] code delivery failed (${(error as Error).name})`);
    return { status: "send-failed" };
  }
  return { status: "sent", claimId };
}

export type CompleteResult =
  | { status: "accepted" }
  /** Codes still wrong, keyed by channel. The claim stays open. */
  | { status: "wrong-code"; channels: Partial<Record<ChannelType, "wrong" | "expired">> }
  /** The link or this attempt is finished; details must be entered again, if at all. */
  | { status: "invalid-link" | "stale" | "account-conflict" };

export async function completeClaim(
  prisma: PrismaClient,
  { secret }: { secret: string },
  token: string,
  claimId: string,
  codes: Partial<Record<ChannelType, string>>,
  now: Date = new Date(),
): Promise<CompleteResult> {
  const invite = await findOpenInvite(prisma, token, now);
  if (!invite) return { status: "invalid-link" };

  const rows = await prisma.inviteVerification.findMany({
    where: { inviteId: invite.id, invite: { claimId } },
  });
  if (rows.length === 0) return { status: "stale" };

  const failed: Partial<Record<ChannelType, "wrong" | "expired">> = {};
  for (const row of rows) {
    if (row.verifiedAt) continue;
    // Count the guess before checking it, in one statement, so parallel requests cannot
    // get more than the limit.
    const { count } = await prisma.inviteVerification.updateMany({
      where: { id: row.id, expiresAt: { gt: now }, attempts: { lt: CODE_MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    });
    if (count === 0) failed[row.type] = "expired";
    else if (!codeMatches(row.codeHash, hashCode(secret, claimId, codes[row.type] ?? ""))) {
      failed[row.type] = "wrong";
    } else {
      await prisma.inviteVerification.updateMany({
        where: { id: row.id },
        data: { verifiedAt: now },
      });
    }
  }
  if (Object.keys(failed).length > 0) return { status: "wrong-code", channels: failed };

  try {
    return await prisma.$transaction((tx) => accept(tx, invite.id, claimId, now));
  } catch (error) {
    // Lost a race to create the same user or channel. Nothing was written.
    if ((error as { code?: string }).code === "P2002") return { status: "stale" };
    throw error;
  }
}

/** Creates the client. Everything or nothing. */
async function accept(
  tx: Prisma.TransactionClient,
  inviteId: string,
  claimId: string,
  now: Date,
): Promise<CompleteResult> {
  // Taking the invite first means only one request can get past this line.
  const { count } = await tx.invite.updateMany({
    where: { id: inviteId, claimId, ...openInvite(now) },
    data: { acceptedAt: now },
  });
  if (count === 0) return { status: "stale" };

  const invite = await tx.invite.findUniqueOrThrow({
    where: { id: inviteId },
    include: { verifications: true },
  });
  const proven = invite.verifications;
  if (proven.length === 0 || proven.some((row) => !row.verifiedAt)) {
    throw new Error("Claim is not fully verified");
  }

  const user = await findOrCreateClient(tx, invite, proven, now);
  if (!user) {
    // Spend nothing: the person can start again with different addresses.
    await tx.invite.update({ where: { id: inviteId }, data: { acceptedAt: null, claimId: null } });
    await tx.inviteVerification.deleteMany({ where: { inviteId } });
    return { status: "account-conflict" };
  }

  const client = await tx.clientProfile.upsert({
    where: { trainerId_userId: { trainerId: invite.trainerId, userId: user.id } },
    create: { trainerId: invite.trainerId, userId: user.id },
    update: {},
    include: { invite: { select: { id: true } } },
  });

  for (const row of proven) {
    // An existing opt-out (STOP) is deliberately left in place.
    const channel = await tx.channel.upsert({
      where: { userId_type: { userId: user.id, type: row.type } },
      create: { userId: user.id, type: row.type, address: row.address, verifiedAt: now },
      // Entering a code sent there shows the address takes mail again.
      update: { verifiedAt: now, bouncedAt: null },
    });
    if (row.consented) {
      await recordConsent(tx, {
        clientProfileId: client.id,
        channelId: channel.id,
        action: "GRANTED",
        source: "INVITE_ACCEPTANCE",
        policyVersion: CONSENT_POLICY_VERSION,
        at: now,
      });
    }
  }

  await tx.invite.update({
    where: { id: inviteId },
    // A profile links to the invite that created it; a repeat invite stays unlinked.
    data: { claimId: null, clientProfileId: client.invite ? null : client.id },
  });
  await tx.inviteVerification.deleteMany({ where: { inviteId } });
  return { status: "accepted" };
}

/**
 * The account the proven addresses belong to, or a new one. Null when they cannot safely be
 * joined to what exists:
 * - they belong to two accounts, to a trainer or admin, or to a suspended account;
 * - an address would be added to, or replaced on, an account without proving every address it
 *   already has. Phone numbers get reassigned, so one old number must not open an account.
 */
async function findOrCreateClient(
  tx: Prisma.TransactionClient,
  invite: { claimName: string | null; claimTimeZone: string | null },
  proven: { type: ChannelType; address: string }[],
  now: Date,
) {
  const email = proven.find((row) => row.type === "EMAIL")?.address;
  const matches = await tx.user.findMany({
    where: {
      OR: [
        ...(email ? [{ email }] : []),
        ...proven.map(({ type, address }) => ({ channels: { some: { type, address } } })),
      ],
    },
    include: { channels: true },
  });

  if (matches.length === 0) {
    return tx.user.create({
      data: {
        name: invite.claimName!,
        timeZone: invite.claimTimeZone!,
        role: "CLIENT",
        email,
        emailVerifiedAt: email ? now : null,
      },
    });
  }

  const [user, ...others] = matches;
  if (!user || others.length > 0 || user.role !== "CLIENT" || user.suspendedAt) return null;

  const has = new Set(user.channels.map(({ type, address }) => `${type}:${address}`));
  if (user.email) has.add(`EMAIL:${user.email}`);
  const offered = new Set(proven.map(({ type, address }) => `${type}:${address}`));
  const addsSomething = [...offered].some((key) => !has.has(key));
  if (!addsSomething) return user;
  if ([...has].some((key) => !offered.has(key))) return null;

  if (email && !user.email) {
    return tx.user.update({ where: { id: user.id }, data: { email, emailVerifiedAt: now } });
  }
  return user;
}
