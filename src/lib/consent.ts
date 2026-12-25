import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { ConsentAction, ConsentSource } from "@/generated/prisma/enums";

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

export type SendBlockReason = "UNVERIFIED" | "OPTED_OUT" | "NO_CONSENT";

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
 * profile or a missing consent record all block.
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
  if (!channel.verifiedAt) return "UNVERIFIED";
  if (channel.optedOutAt) return "OPTED_OUT";
  return channel.consentEvents[0]?.action === "GRANTED" ? null : "NO_CONSENT";
}
