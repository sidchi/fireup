/** A client's own view of what they have agreed to, and their means of changing it. */
import type { PrismaClient } from "@/generated/prisma/client";
import { recordConsent } from "@/lib/consent";
import { CONSENT_POLICY_VERSION, consentWording } from "@/lib/invite/policy";

/** Latest first. On a tie REVOKED wins, as it does when sending (see consent.ts). */
const LATEST_FIRST = [{ createdAt: "desc" }, { action: "desc" }] as const;

/** One entry per trainer and channel, with the history of choices made about it. */
export async function listConsents(prisma: PrismaClient, userId: string) {
  const [relationships, channels] = await Promise.all([
    prisma.clientProfile.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        trainer: { select: { businessName: true } },
        consentEvents: {
          orderBy: [...LATEST_FIRST],
          select: { id: true, channelId: true, action: true, source: true, createdAt: true },
        },
      },
    }),
    prisma.channel.findMany({
      where: { userId },
      orderBy: { type: "asc" },
      select: {
        id: true,
        type: true,
        address: true,
        verifiedAt: true,
        optedOutAt: true,
        bouncedAt: true,
      },
    }),
  ]);
  return relationships.flatMap(({ id: clientProfileId, trainer, consentEvents }) =>
    channels.map((channel) => {
      const history = consentEvents.filter((event) => event.channelId === channel.id);
      return {
        clientProfileId,
        trainer: trainer.businessName,
        channel,
        /** Whether messages may be sent: agreed, and not stopped by an opt-out. */
        allowed: history[0]?.action === "GRANTED" && channel.optedOutAt === null,
        wording: consentWording(channel.type, trainer.businessName),
        history,
      };
    }),
  );
}

export type ConsentChange = "done" | "unchanged" | "not-found";

/**
 * Allows or withdraws messages from one trainer on one channel. Allowing also lifts an opt-out
 * (STOP or unsubscribe): it is the person themselves, signed in, asking again. It restores only
 * this trainer, as the opt-out withdrew the others' consent one by one.
 */
export async function setConsent(
  prisma: PrismaClient,
  userId: string,
  target: { clientProfileId: string; channelId: string },
  allow: boolean,
  now: Date = new Date(),
): Promise<ConsentChange> {
  return prisma.$transaction(async (tx) => {
    const { clientProfileId, channelId } = target;
    const profile = await tx.clientProfile.count({ where: { id: clientProfileId, userId } });
    const channel = await tx.channel.findFirst({
      where: { id: channelId, userId, verifiedAt: { not: null } },
      select: { optedOutAt: true },
    });
    if (profile === 0 || !channel) return "not-found";

    const latest = await tx.consentEvent.findFirst({
      where: { clientProfileId, channelId },
      orderBy: [...LATEST_FIRST],
      select: { action: true },
    });
    const granted = latest?.action === "GRANTED";
    const lifting = allow && channel.optedOutAt !== null;
    if (granted === allow && !lifting) return "unchanged";

    if (lifting) await tx.channel.update({ where: { id: channelId }, data: { optedOutAt: null } });
    if (granted !== allow) {
      await recordConsent(tx, {
        clientProfileId,
        channelId,
        action: allow ? "GRANTED" : "REVOKED",
        source: "SETTINGS",
        policyVersion: CONSENT_POLICY_VERSION,
        at: now,
      });
    }
    return "done";
  });
}
