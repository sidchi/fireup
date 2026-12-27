/** Deletes what has been kept long enough. Run daily by the dispatcher. */
import type { PrismaClient } from "@/generated/prisma/client";
import type { FileStore } from "@/lib/files/store";
import { removeBlobs } from "@/lib/plan/attachments";

import { PURGE_BATCH, RETENTION_DAYS } from "./policy";

const DAY_MS = 24 * 60 * 60 * 1000;

export type PurgeSummary = Record<
  "invites" | "signInLinks" | "messages" | "replies" | "auditEvents",
  number
>;

/**
 * Removes at most `batch` of each kind (sign-in links are all expired ones: they are tiny and
 * short-lived). A backlog is worked off over the following days. Returns counts only.
 */
export async function purgeExpired(
  prisma: PrismaClient,
  files: FileStore,
  now: Date = new Date(),
  batch: number = PURGE_BATCH,
): Promise<PurgeSummary> {
  const before = (days: number) => new Date(now.getTime() - days * DAY_MS);
  const ids = (rows: { id: string }[]) => ({ id: { in: rows.map((row) => row.id) } });
  const take = { select: { id: true }, take: batch } as const;

  const inviteCutoff = before(RETENTION_DAYS.unusedInvites);
  const invites = await prisma.invite.findMany({
    where: {
      acceptedAt: null,
      OR: [{ expiresAt: { lt: inviteCutoff } }, { revokedAt: { lt: inviteCutoff } }],
    },
    ...take,
  });
  await prisma.invite.deleteMany({ where: ids(invites) });

  const signInLinks = await prisma.verificationToken.deleteMany({
    where: { expires: { lt: now } },
  });

  const conversationCutoff = before(RETENTION_DAYS.conversations);
  const messages = await prisma.message.findMany({
    // One still on the queue is left for the worker to expire.
    where: { createdAt: { lt: conversationCutoff }, status: { notIn: ["QUEUED", "SENDING"] } },
    ...take,
  });
  await prisma.message.deleteMany({ where: ids(messages) });

  const replies = await prisma.reply.findMany({
    where: { receivedAt: { lt: conversationCutoff } },
    select: { id: true, mediaKey: true },
    take: batch,
  });
  await prisma.reply.deleteMany({ where: ids(replies) });
  await removeBlobs(
    files,
    replies.flatMap((reply) => (reply.mediaKey ? [reply.mediaKey] : [])),
  );

  const events = await prisma.auditEvent.findMany({
    where: { createdAt: { lt: before(RETENTION_DAYS.auditEvents) } },
    ...take,
  });
  await prisma.auditEvent.deleteMany({ where: ids(events) });

  return {
    invites: invites.length,
    signInLinks: signInLinks.count,
    messages: messages.length,
    replies: replies.length,
    auditEvents: events.length,
  };
}
