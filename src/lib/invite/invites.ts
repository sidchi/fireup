/**
 * Invites from the trainer's side: create, list, revoke, and look one up by the token in its link.
 * Every function that takes a `trainerId` expects the signed-in trainer's own, never one from the
 * request.
 */
import { createHash, randomBytes } from "node:crypto";

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { consumeRateLimit } from "@/lib/rate-limit";

export const INVITE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** Invites a trainer may create per day. Each one can cause messages to be sent. */
export const INVITE_DAILY_LIMIT = { limit: 30, windowMs: 24 * 60 * 60 * 1000 } as const;

export type InviteStatus = "PENDING" | "ACCEPTED" | "REVOKED" | "EXPIRED";

export function inviteStatus(
  invite: { acceptedAt: Date | null; revokedAt: Date | null; expiresAt: Date },
  now: Date = new Date(),
): InviteStatus {
  if (invite.acceptedAt) return "ACCEPTED";
  if (invite.revokedAt) return "REVOKED";
  return invite.expiresAt > now ? "PENDING" : "EXPIRED";
}

/** The token is 256 random bits, so an unkeyed hash is enough to make a leaked row useless. */
export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * An invite that can still be accepted: not accepted, not revoked, not expired, and from a
 * trainer who is not suspended.
 */
export function openInvite(now: Date): Prisma.InviteWhereInput {
  return {
    acceptedAt: null,
    revokedAt: null,
    expiresAt: { gt: now },
    trainer: { user: { suspendedAt: null } },
  };
}

export type NewInvite = { name: string; email: string | null; phone: string | null };

/**
 * Returns the only copy of the token; the database keeps its hash. Null if the trainer has
 * reached the daily limit.
 */
export async function createInvite(
  prisma: PrismaClient,
  trainerId: string,
  { name, email, phone }: NewInvite,
  now: Date = new Date(),
): Promise<{ id: string; token: string } | null> {
  const allowed = await consumeRateLimit(
    prisma,
    { scope: "invite-create", subject: trainerId, ...INVITE_DAILY_LIMIT },
    now,
  );
  if (!allowed) return null;

  // Addresses typed into an invite that lapsed have no further use.
  await prisma.inviteVerification.deleteMany({
    where: { invite: { trainerId, expiresAt: { lte: now } } },
  });
  const token = randomBytes(32).toString("base64url");
  const { id } = await prisma.invite.create({
    data: {
      trainerId,
      name,
      email,
      phone,
      tokenHash: hashInviteToken(token),
      createdAt: now,
      expiresAt: new Date(now.getTime() + INVITE_MAX_AGE_MS),
    },
    select: { id: true },
  });
  return { id, token };
}

/** False if there was nothing of this trainer's to revoke. */
export async function revokeInvite(
  prisma: PrismaClient,
  trainerId: string,
  inviteId: string,
  now: Date = new Date(),
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.invite.updateMany({
      where: { id: inviteId, trainerId, acceptedAt: null, revokedAt: null },
      data: { revokedAt: now, claimId: null },
    });
    if (count === 0) return false;
    await tx.inviteVerification.deleteMany({ where: { inviteId } });
    return true;
  });
}

/** Invites not yet accepted, newest first. Accepted ones show up as clients. */
export function listUnacceptedInvites(prisma: PrismaClient, trainerId: string) {
  return prisma.invite.findMany({
    where: { trainerId, acceptedAt: null },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      expiresAt: true,
      acceptedAt: true,
      revokedAt: true,
    },
  });
}

/**
 * The trainer's clients, with only the channels this client agreed to hear from this trainer on.
 * Addresses a client gave another trainer stay invisible.
 */
export async function listClients(prisma: PrismaClient, trainerId: string) {
  const clients = await prisma.clientProfile.findMany({
    where: { trainerId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      user: { select: { name: true, timeZone: true } },
      consentEvents: {
        orderBy: [{ createdAt: "desc" }, { action: "desc" }],
        select: {
          action: true,
          channel: {
            select: { id: true, type: true, address: true, optedOutAt: true, bouncedAt: true },
          },
        },
      },
    },
  });
  return clients.map(({ id, user, consentEvents }) => {
    const latest = new Map<string, (typeof consentEvents)[number]>();
    for (const event of consentEvents) {
      if (!latest.has(event.channel.id)) latest.set(event.channel.id, event);
    }
    return {
      id,
      name: user.name,
      timeZone: user.timeZone,
      channels: [...latest.values()]
        .map(({ action, channel }) => ({
          type: channel.type,
          address: channel.address,
          status: channel.optedOutAt
            ? ("OPTED_OUT" as const)
            : channel.bouncedAt
              ? ("BOUNCED" as const)
              : action === "GRANTED"
                ? ("CONSENTED" as const)
                : ("WITHDRAWN" as const),
        }))
        .sort((a, b) => a.type.localeCompare(b.type)),
    };
  });
}

/** What the invite page needs, or null for any link that no longer works. */
export function findOpenInvite(prisma: PrismaClient, token: string, now: Date = new Date()) {
  return prisma.invite.findFirst({
    where: { tokenHash: hashInviteToken(token), ...openInvite(now) },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      trainer: { select: { businessName: true } },
    },
  });
}
