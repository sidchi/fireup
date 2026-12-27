/**
 * Putting messages on the queue, and taking dead letters off it. The queue is the `Message`
 * table; `worker.ts` sends what is on it.
 */
import type { Message, Prisma, PrismaClient } from "@/generated/prisma/client";
import { type SendBlockReason, sendBlockReason } from "@/lib/consent";

/**
 * How long a message stays worth sending. It is also shorter than the 24 hours Resend
 * remembers an idempotency key, so automatic retries can never outlive the deduplication.
 */
export const DEFAULT_TTL_MS = 12 * 60 * 60 * 1000;

export type NewMessage = {
  clientProfileId: string;
  channelId: string;
  sessionId?: string;
  /** Names the intent, e.g. "occurrence:<id>:EMAIL", not the attempt. */
  idempotencyKey: string;
  subject?: string;
  body: string;
  /** Email only. */
  html?: string;
  /** WhatsApp only: what to send instead of `body` once the 24-hour window has closed. */
  template?: { name: string; params: string[] };
  /** WhatsApp only: a file of `sessionId` to send along. */
  mediaAttachmentId?: string;
};

export type EnqueueResult =
  | { outcome: "queued" | "duplicate"; message: Message }
  /** The key was already used for something else: a bug in the caller, so nothing is sent. */
  | { outcome: "key-conflict" | "not-found" }
  | { outcome: "blocked"; reason: SendBlockReason };

/**
 * Queues one message for a trainer's client. Safe to repeat: the same key and content return
 * the message already queued, whatever has happened to it since.
 */
export async function enqueueMessage(
  prisma: PrismaClient,
  trainerId: string,
  input: NewMessage,
  now: Date = new Date(),
): Promise<EnqueueResult> {
  const { clientProfileId, channelId, idempotencyKey, body } = input;
  const sessionId = input.sessionId ?? null;
  const subject = input.subject ?? null;
  const html = input.html ?? null;
  const templateName = input.template?.name ?? null;
  const templateParams = input.template ? JSON.stringify(input.template.params) : null;
  const mediaAttachmentId = input.mediaAttachmentId ?? null;

  const client = await prisma.clientProfile.findUnique({
    where: { id: clientProfileId, trainerId },
    select: { userId: true },
  });
  if (!client) return { outcome: "not-found" };

  const replay = async (): Promise<EnqueueResult | null> => {
    const message = await prisma.message.findUnique({ where: { idempotencyKey } });
    if (!message) return null;
    const same =
      message.clientProfileId === clientProfileId &&
      message.channelId === channelId &&
      message.sessionId === sessionId &&
      message.subject === subject &&
      message.body === body &&
      message.html === html &&
      message.templateName === templateName &&
      message.templateParams === templateParams &&
      message.mediaAttachmentId === mediaAttachmentId;
    return same ? { outcome: "duplicate", message } : { outcome: "key-conflict" };
  };
  const earlier = await replay();
  if (earlier) return earlier;

  const { userId } = client;
  const channel = await prisma.channel.findUnique({
    where: { id: channelId, userId },
    select: { id: true },
  });
  if (!channel) return { outcome: "not-found" };
  // The database cannot check this one: a session must be this client's own.
  if (sessionId) {
    const own = await prisma.session.count({
      where: { id: sessionId, plan: { clientProfileId } },
    });
    if (own === 0) return { outcome: "not-found" };
  }
  // Nor this one: a file must be on that session.
  if (mediaAttachmentId) {
    const own = sessionId
      ? await prisma.attachment.count({ where: { id: mediaAttachmentId, sessionId } })
      : 0;
    if (own === 0) return { outcome: "not-found" };
  }
  const reason = await sendBlockReason(prisma, { clientProfileId, channelId });
  if (reason) return { outcome: "blocked", reason };

  try {
    const message = await prisma.message.create({
      data: {
        clientProfileId,
        channelId,
        userId,
        sessionId,
        idempotencyKey,
        subject,
        body,
        html,
        templateName,
        templateParams,
        mediaAttachmentId,
        nextAttemptAt: now,
        expiresAt: new Date(now.getTime() + DEFAULT_TTL_MS),
      },
    });
    return { outcome: "queued", message };
  } catch (error) {
    // A concurrent call with the same key got there first.
    if ((error as { code?: string }).code !== "P2002") throw error;
    const winner = await replay();
    if (!winner) throw error;
    return winner;
  }
}

/**
 * Puts a dead letter back with a fresh set of attempts. A person decides this: if the outcome
 * of the last send was unknown, the client may receive it twice. False if the message is not
 * this trainer's or is not dead.
 */
export async function requeueMessage(
  prisma: Prisma.TransactionClient,
  trainerId: string,
  messageId: string,
  now: Date = new Date(),
): Promise<boolean> {
  const { count } = await prisma.message.updateMany({
    where: { id: messageId, status: "DEAD", clientProfile: { trainerId } },
    data: {
      status: "QUEUED",
      attempts: 0,
      lastError: null,
      nextAttemptAt: now,
      expiresAt: new Date(now.getTime() + DEFAULT_TTL_MS),
    },
  });
  return count > 0;
}
