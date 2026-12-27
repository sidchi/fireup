import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { ConsentAction, ConsentSource } from "@/generated/prisma/enums";
import { CONSENT_POLICY_VERSION } from "@/lib/invite/policy";

export type ConsentTarget = {
  clientProfileId: string;
  channelId: string;
};

export type ConsentRecord = ConsentTarget & {
  action: ConsentAction;
  source: ConsentSource;
  policyVersion: string;
  at?: Date;
};

export type SendBlockReason = "SUSPENDED" | "UNVERIFIED" | "OPTED_OUT" | "BOUNCED" | "NO_CONSENT";

/**
 * Appends a consent event. The person is taken from the channel, and the database rejects a
 * client profile that belongs to anyone else (composite foreign keys).
 */
export async function recordConsent(prisma: Prisma.TransactionClient, record: ConsentRecord) {
  const { userId } = await prisma.channel.findUniqueOrThrow({
    where: { id: record.channelId },
    select: { userId: true },
  });
  return prisma.consentEvent.create({
    data: {
      userId,
      clientProfileId: record.clientProfileId,
      channelId: record.channelId,
      action: record.action,
      source: record.source,
      policyVersion: record.policyVersion,
      createdAt: record.at,
    },
  });
}

/**
 * Why this trainer may not message this client on this channel, or null if they may. Every
 * outbound send must pass through here. Fails closed: an unknown channel, another person's
 * profile or a missing consent record all block. So does suspension, of either person.
 */
export async function sendBlockReason(
  prisma: PrismaClient,
  { clientProfileId, channelId }: ConsentTarget,
): Promise<SendBlockReason | null> {
  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: {
      verifiedAt: true,
      optedOutAt: true,
      bouncedAt: true,
      consentEvents: {
        where: { clientProfileId },
        // Latest wins. On a tie REVOKED sorts first on both databases (by name in SQLite,
        // by declaration order in Postgres), so a tie fails closed.
        orderBy: [{ createdAt: "desc" }, { action: "desc" }],
        take: 1,
        select: { action: true },
      },
    },
  });
  if (!channel) return "NO_CONSENT";
  const suspended = await prisma.clientProfile.count({
    where: {
      id: clientProfileId,
      OR: [
        { user: { suspendedAt: { not: null } } },
        { trainer: { user: { suspendedAt: { not: null } } } },
      ],
    },
  });
  if (suspended > 0) return "SUSPENDED";
  if (!channel.verifiedAt) return "UNVERIFIED";
  if (channel.optedOutAt) return "OPTED_OUT";
  if (channel.bouncedAt) return "BOUNCED";
  return channel.consentEvents[0]?.action === "GRANTED" ? null : "NO_CONSENT";
}

/**
 * Opts a channel out for every trainer (unsubscribe, spam complaint, STOP) and records the
 * withdrawal against each relationship that had consent. False if there was nothing to do: the
 * channel is unknown or already opted out.
 */
export async function optOutChannel(
  prisma: PrismaClient,
  channelId: string,
  source: ConsentSource,
  now: Date = new Date(),
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.channel.updateMany({
      where: { id: channelId, optedOutAt: null },
      data: { optedOutAt: now },
    });
    if (count === 0) {
      // Already opted out. Remember the latest request, so that an older START cannot undo it.
      await tx.channel.updateMany({
        where: { id: channelId, optedOutAt: { lt: now } },
        data: { optedOutAt: now },
      });
      return false;
    }

    const events = await tx.consentEvent.findMany({
      where: { channelId },
      orderBy: [{ createdAt: "desc" }, { action: "desc" }],
      select: { clientProfileId: true, action: true },
    });
    const latest = new Map<string, ConsentAction>();
    for (const { clientProfileId, action } of events) {
      if (!latest.has(clientProfileId)) latest.set(clientProfileId, action);
    }
    for (const [clientProfileId, action] of latest) {
      if (action !== "GRANTED") continue;
      await recordConsent(tx, {
        clientProfileId,
        channelId,
        action: "REVOKED",
        source,
        policyVersion: CONSENT_POLICY_VERSION,
        at: now,
      });
    }
    return true;
  });
}

/**
 * Undoes a STOP (the client wrote START): clears the opt-out and restores the consents that a
 * keyword withdrew. Consent withdrawn any other way stays withdrawn. `sentAt` is when the client
 * asked: a START older than the opt-out, delivered late, changes nothing.
 */
export async function optInChannel(
  prisma: PrismaClient,
  channelId: string,
  sentAt: Date,
  now: Date = new Date(),
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.channel.updateMany({
      where: { id: channelId, optedOutAt: { lte: sentAt } },
      data: { optedOutAt: null },
    });
    if (count === 0) return false;

    const events = await tx.consentEvent.findMany({
      where: { channelId },
      orderBy: [{ createdAt: "desc" }, { action: "desc" }],
      select: { clientProfileId: true, action: true, source: true },
    });
    const seen = new Set<string>();
    for (const { clientProfileId, action, source } of events) {
      if (seen.has(clientProfileId)) continue;
      seen.add(clientProfileId);
      if (action !== "REVOKED" || source !== "INBOUND_KEYWORD") continue;
      await recordConsent(tx, {
        clientProfileId,
        channelId,
        action: "GRANTED",
        source: "INBOUND_KEYWORD",
        policyVersion: CONSENT_POLICY_VERSION,
        at: now,
      });
    }
    return true;
  });
}
