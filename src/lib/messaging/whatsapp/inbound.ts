/**
 * What clients write to the business number.
 *
 * - **Stored once.** Meta redelivers webhooks; `Reply.providerMessageId` is unique.
 * - **STOP first.** The opt-out is applied before the reply is stored, so a crash between the
 *   two leaves the redelivery to finish the job, never a lost STOP.
 * - **One trainer sees it.** The number is shared by all trainers, so a reply is matched to one
 *   relationship, and stored for nobody when that would be a guess.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { optInChannel, optOutChannel } from "@/lib/consent";
import { consumeRateLimit } from "@/lib/rate-limit";

import { object, type Raw, string, time } from "./json";

export const MAX_BODY_CHARS = 4096;
/** Far more than a person types, low enough that a loop cannot fill the database. */
export const REPLY_LIMIT = { limit: 500, windowMs: 24 * 60 * 60 * 1000 } as const;
export const MEDIA_LIMIT = { limit: 30, windowMs: 24 * 60 * 60 * 1000 } as const;
/** Meta stamps whole seconds, on its own clock. */
const CLOCK_SKEW_MS = 60_000;

export type InboundMessage = {
  /** The sender's number, digits only. */
  from: string;
  at: Date;
  /** Meta's message id. Without one a message cannot be stored safely. */
  id: string | null;
  /** The message of ours that was quoted or reacted to. */
  contextId: string | null;
  text: string | null;
  media: { id: string; contentType: string; fileName: string | null } | null;
};

const MEDIA_TYPES = new Set(["image", "video", "audio", "document", "sticker"]);

function content(type: string, raw: Raw): Pick<InboundMessage, "text" | "media"> | null {
  const part = object(raw[type]);
  if (type === "text") return { text: string(part.body), media: null };
  // A quick-reply button on a template, or a choice from an interactive message.
  if (type === "button") return { text: string(part.text), media: null };
  if (type === "interactive") {
    const choice = object(part.button_reply ?? part.list_reply);
    return { text: string(choice.title), media: null };
  }
  if (type === "reaction") {
    // Taking a reaction back arrives without an emoji: nothing to show.
    const emoji = string(part.emoji);
    return emoji ? { text: emoji, media: null } : null;
  }
  if (MEDIA_TYPES.has(type)) {
    const id = string(part.id);
    const contentType = string(part.mime_type) ?? "";
    const media = id ? { id, contentType, fileName: string(part.filename) } : null;
    return { text: string(part.caption), media };
  }
  // Notices such as a changed number are Meta talking, not the client.
  if (type === "system") return null;
  // Locations and contact cards are deliberately not kept; the trainer learns one arrived.
  return { text: "[A message of a kind fireup does not show]", media: null };
}

/** Null if there is no sender or time. A message with nothing to show has a null `id`. */
export function parseInbound(raw: Raw): InboundMessage | null {
  const from = string(raw.from);
  const at = time(raw.timestamp);
  if (!from || !at) return null;
  const type = string(raw.type);
  const parsed = type ? content(type, raw) : null;
  const quoted = type === "reaction" ? object(raw.reaction).message_id : object(raw.context).id;
  return {
    from,
    at,
    id: parsed ? string(raw.id) : null,
    contextId: string(quoted),
    text: parsed?.text?.slice(0, MAX_BODY_CHARS) ?? null,
    media: parsed?.media ?? null,
  };
}

const STOP_WORDS = new Set(["stop", "stop all", "stopall", "unsubscribe", "opt out", "optout"]);
const START_WORDS = new Set(["start", "unstop"]);

/**
 * Only a message that is the keyword and nothing else. "Stop the squats" is for the trainer.
 */
export function keywordOf(text: string | null): "stop" | "start" | null {
  const word = (text ?? "")
    .trim()
    .replace(/[.!]+$/, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
  if (STOP_WORDS.has(word)) return "stop";
  return START_WORDS.has(word) ? "start" : null;
}

type Match = { clientProfileId: string; sessionId: string | null; inReplyToId: string | null };

/**
 * Whose conversation this belongs to:
 * 1. the message they quoted;
 * 2. otherwise whoever last sent them something before they wrote;
 * 3. otherwise their only trainer, or the only one they have agreed to hear from.
 */
async function match(
  prisma: PrismaClient,
  channel: { id: string; userId: string },
  { contextId, at }: InboundMessage,
): Promise<Match | null> {
  const select = { id: true, clientProfileId: true, sessionId: true } as const;
  const quoted = contextId
    ? await prisma.message.findFirst({
        where: { providerMessageId: contextId, channelId: channel.id },
        select,
      })
    : null;
  const message =
    quoted ??
    (await prisma.message.findFirst({
      where: { channelId: channel.id, sentAt: { lte: new Date(at.getTime() + CLOCK_SKEW_MS) } },
      orderBy: [{ sentAt: "desc" }, { id: "desc" }],
      select,
    }));
  if (message) {
    const { clientProfileId, sessionId } = message;
    return { clientProfileId, sessionId, inReplyToId: quoted?.id ?? null };
  }

  const profiles = await prisma.clientProfile.findMany({
    where: { userId: channel.userId },
    select: {
      id: true,
      consentEvents: {
        where: { channelId: channel.id },
        orderBy: [{ createdAt: "desc" }, { action: "desc" }],
        take: 1,
        select: { action: true },
      },
    },
  });
  const candidates =
    profiles.length === 1
      ? profiles
      : profiles.filter(({ consentEvents }) => consentEvents[0]?.action === "GRANTED");
  const [only, ...others] = candidates;
  return only && others.length === 0
    ? { clientProfileId: only.id, sessionId: null, inReplyToId: null }
    : null;
}

/**
 * Opens the window, acts on STOP and START, and stores the reply. Returns the reply's id if it
 * has a file still to download. `onStored` is told whose conversation got something new.
 */
export async function receiveInbound(
  prisma: PrismaClient,
  message: InboundMessage,
  now: Date = new Date(),
  onStored?: (clientProfileId: string) => void,
): Promise<string | null> {
  // The message's own time, never later than now, so a redelivery cannot extend the window.
  const at = message.at > now ? now : message.at;
  const address = `+${message.from}`;
  await prisma.channel.updateMany({
    where: {
      type: "WHATSAPP",
      address,
      OR: [{ lastInboundAt: null }, { lastInboundAt: { lt: at } }],
    },
    data: { lastInboundAt: at },
  });

  const { id: providerMessageId } = message;
  if (!providerMessageId) return null;
  const channel = await prisma.channel.findUnique({
    where: { type_address: { type: "WHATSAPP", address }, verifiedAt: { not: null } },
    select: { id: true, userId: true },
  });
  // A number nobody has proven is theirs: nothing to attach this to.
  if (!channel) return null;

  const stored = await prisma.reply.findUnique({
    where: { providerMessageId },
    select: { id: true, providerMediaId: true },
  });
  // A redelivery: the keyword has had its effect, and must not undo a later one.
  if (stored) return stored.providerMediaId ? stored.id : null;

  const keyword = keywordOf(message.text);
  if (keyword === "stop") await optOutChannel(prisma, channel.id, "INBOUND_KEYWORD", at);
  if (keyword === "start") await optInChannel(prisma, channel.id, at, now);

  const found = await match(prisma, channel, message);
  if (!found) return null;
  const allowed = (scope: string, limit: { limit: number; windowMs: number }) =>
    consumeRateLimit(prisma, { scope, subject: channel.id, ...limit }, now);
  if (!(await allowed("reply", REPLY_LIMIT))) return null;

  const { media } = message;
  const download = media !== null && (await allowed("reply-media", MEDIA_LIMIT));
  try {
    const { id } = await prisma.reply.create({
      data: {
        ...found,
        channelId: channel.id,
        userId: channel.userId,
        providerMessageId,
        body: message.text,
        receivedAt: at,
        providerMediaId: download ? media.id : null,
        // What Meta says it is, until the bytes are here to be checked.
        mediaContentType: media?.contentType ?? null,
        mediaFileName: media?.fileName ?? null,
        mediaError: media && !download ? "daily-limit" : null,
      },
      select: { id: true },
    });
    onStored?.(found.clientProfileId);
    return download ? id : null;
  } catch (error) {
    // The same webhook, delivered twice at once.
    if ((error as { code?: string }).code === "P2002") return null;
    throw error;
  }
}
