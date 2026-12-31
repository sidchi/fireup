/**
 * The trainer's side of the conversations. A conversation is one `ClientProfile`: what was sent
 * to that client for this trainer, and what was matched back to them.
 *
 * Every function that takes a `trainerId` expects the signed-in trainer's own, never one from the
 * request.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import type { ChannelType, MessageStatus } from "@/generated/prisma/enums";
import { sendBlockReason, type SendBlockReason } from "@/lib/consent";
import { isWindowOpen } from "@/lib/messaging/whatsapp/window";

/** How much of a conversation is shown, newest last. */
export const THREAD_LIMIT = 100;

export type ThreadFile =
  | { state: "ready"; url: string; name: string; isImage: boolean }
  | { state: "waiting" | "unavailable" };

export type ThreadEntry = {
  id: string;
  at: Date;
  sessionTitle: string | null;
  body: string | null;
} & (
  | {
      from: "trainer";
      channel: ChannelType;
      status: MessageStatus;
      error: string | null;
      fileName: string | null;
    }
  /** `channel` is null for a message written in the app. */
  | { from: "client"; channel: ChannelType | null; unread: boolean; file: ThreadFile | null }
);

export type ReplyOption = {
  channel: ChannelType;
  /** Null when the trainer may write on this channel now. */
  unavailable: SendBlockReason | "WINDOW_CLOSED" | null;
};

export type Thread = {
  client: { id: string; name: string; timeZone: string };
  entries: ThreadEntry[];
  options: ReplyOption[];
};

/**
 * The unsubscribe line is the client's, not part of the conversation: a trainer who followed it
 * would opt their client out.
 */
export const withoutUnsubscribeLine = (body: string) =>
  body.replace(/\n*^Unsubscribe: \S+\/unsubscribe\/\S+$/m, "");

/**
 * WhatsApp's window belongs to the business number, which every trainer shares. Judging it by
 * what this trainer received, not by `Channel.lastInboundAt`, never tells one trainer that their
 * client has just written to another.
 */
export async function isReplyWindowOpen(
  prisma: PrismaClient,
  clientProfileId: string,
  channelId: string,
  now: Date,
): Promise<boolean> {
  const latest = await prisma.reply.findFirst({
    where: { clientProfileId, channelId },
    orderBy: { receivedAt: "desc" },
    select: { receivedAt: true },
  });
  return isWindowOpen(latest?.receivedAt ?? null, now);
}

/** The channels this client gave this trainer, and whether each can be written to now. */
async function replyOptions(
  prisma: PrismaClient,
  clientProfileId: string,
  now: Date,
): Promise<ReplyOption[]> {
  const channels = await prisma.channel.findMany({
    where: { consentEvents: { some: { clientProfileId } } },
    select: { id: true, type: true },
    orderBy: { type: "desc" },
  });
  const options = await Promise.all(
    channels.map(async ({ id, type }) => {
      let unavailable: ReplyOption["unavailable"] = await sendBlockReason(prisma, {
        clientProfileId,
        channelId: id,
      });
      if (!unavailable && type === "WHATSAPP") {
        const open = await isReplyWindowOpen(prisma, clientProfileId, id, now);
        if (!open) unavailable = "WINDOW_CLOSED";
      }
      return { channel: type, unavailable };
    }),
  );
  // WhatsApp first, wherever the database puts it.
  return options.sort((a, b) => b.channel.localeCompare(a.channel));
}

type StoredReply = {
  id: string;
  mediaKey: string | null;
  providerMediaId: string | null;
  mediaContentType: string | null;
  mediaFileName: string | null;
  mediaError: string | null;
};

function threadFile(reply: StoredReply): ThreadFile | null {
  if (reply.mediaKey) {
    return {
      state: "ready",
      url: `/api/replies/${reply.id}/media`,
      name: reply.mediaFileName ?? "file",
      isImage: reply.mediaContentType?.startsWith("image/") ?? false,
    };
  }
  if (reply.providerMediaId) return { state: "waiting" };
  return reply.mediaError ? { state: "unavailable" } : null;
}

/** Null if this is not one of the trainer's clients. */
export async function findThread(
  prisma: PrismaClient,
  trainerId: string,
  clientProfileId: string,
  now: Date = new Date(),
): Promise<Thread | null> {
  const client = await prisma.clientProfile.findUnique({
    where: { id: clientProfileId, trainerId },
    select: { id: true, user: { select: { name: true, timeZone: true } } },
  });
  if (!client) return null;

  const related = {
    channel: { select: { type: true } },
    session: { select: { title: true } },
  } as const;
  const [messages, replies] = await Promise.all([
    prisma.message.findMany({
      where: { clientProfileId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: THREAD_LIMIT,
      include: related,
    }),
    prisma.reply.findMany({
      where: { clientProfileId },
      orderBy: [{ receivedAt: "desc" }, { id: "desc" }],
      take: THREAD_LIMIT,
      include: related,
    }),
  ]);

  const fileIds = messages.flatMap((m) => (m.mediaAttachmentId ? [m.mediaAttachmentId] : []));
  const attachments = await prisma.attachment.findMany({
    where: { id: { in: fileIds } },
    select: { id: true, fileName: true },
  });
  const fileNames = new Map(attachments.map(({ id, fileName }) => [id, fileName]));

  const entries: ThreadEntry[] = [
    ...messages.map((message) => ({
      from: "trainer" as const,
      id: message.id,
      channel: message.channel.type,
      at: message.sentAt ?? message.createdAt,
      sessionTitle: message.session?.title ?? null,
      body: withoutUnsubscribeLine(message.body),
      status: message.status,
      error: message.lastError,
      fileName: message.mediaAttachmentId
        ? (fileNames.get(message.mediaAttachmentId) ?? "removed file")
        : null,
    })),
    ...replies.map((reply) => ({
      from: "client" as const,
      id: reply.id,
      channel: reply.channel?.type ?? null,
      at: reply.receivedAt,
      sessionTitle: reply.session?.title ?? null,
      body: reply.body,
      unread: reply.readAt === null,
      file: threadFile(reply),
    })),
  ];
  entries.sort((a, b) => a.at.getTime() - b.at.getTime() || a.id.localeCompare(b.id));

  return {
    client: { id: client.id, ...client.user },
    entries: entries.slice(-THREAD_LIMIT),
    options: await replyOptions(prisma, clientProfileId, now),
  };
}

export type Conversation = {
  clientProfileId: string;
  name: string;
  unread: number;
  lastAt: Date;
  preview: string;
};

const PREVIEW_CHARS = 100;

const preview = (body: string | null) => {
  const line = (body ?? "").replace(/\s+/g, " ").trim();
  if (!line) return "Sent a file";
  const chars = [...line];
  return chars.length > PREVIEW_CHARS ? `${chars.slice(0, PREVIEW_CHARS).join("")}…` : line;
};

/** Conversations with something in them: unread ones first, then the most recent. */
export async function listConversations(
  prisma: PrismaClient,
  trainerId: string,
): Promise<Conversation[]> {
  const clients = await prisma.clientProfile.findMany({
    where: { trainerId, OR: [{ replies: { some: {} } }, { messages: { some: {} } }] },
    select: {
      id: true,
      user: { select: { name: true } },
      replies: {
        orderBy: { receivedAt: "desc" },
        take: 1,
        select: { receivedAt: true, body: true },
      },
      messages: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { createdAt: true, sentAt: true, body: true },
      },
      _count: { select: { replies: { where: { readAt: null } } } },
    },
  });
  return clients
    .map(({ id, user, replies: [reply], messages: [message], _count }) => {
      const sent = message && { at: message.sentAt ?? message.createdAt, body: message.body };
      const received = reply && { at: reply.receivedAt, body: reply.body };
      const latest = !received || (sent && sent.at > received.at) ? sent! : received;
      return {
        clientProfileId: id,
        name: user.name,
        unread: _count.replies,
        lastAt: latest.at,
        preview: preview(latest.body),
      };
    })
    .sort(
      (a, b) =>
        Number(b.unread > 0) - Number(a.unread > 0) || b.lastAt.getTime() - a.lastAt.getTime(),
    );
}

export function countUnread(prisma: PrismaClient, trainerId: string): Promise<number> {
  return prisma.reply.count({ where: { readAt: null, clientProfile: { trainerId } } });
}

/**
 * Marks the replies the trainer was actually shown, by id, so one that arrives while the page is
 * open stays unread. Once nothing is unread, the next reply may send an email again.
 */
export async function markRead(
  prisma: PrismaClient,
  trainerId: string,
  clientProfileId: string,
  replyIds: string[],
  now: Date = new Date(),
): Promise<number> {
  const { count } = await prisma.reply.updateMany({
    where: {
      id: { in: replyIds.slice(0, THREAD_LIMIT) },
      clientProfileId,
      clientProfile: { trainerId },
      readAt: null,
    },
    data: { readAt: now },
  });
  await prisma.clientProfile.updateMany({
    where: { id: clientProfileId, trainerId, replies: { none: { readAt: null } } },
    data: { notifiedAt: null, pushedAt: null },
  });
  return count;
}
