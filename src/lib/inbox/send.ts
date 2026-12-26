/**
 * A trainer writing back from the platform. The message goes on the same queue as plans, so
 * consent, STOP, the 24-hour window and retries apply to it unchanged, and is then sent at once.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import type { ChannelType } from "@/generated/prisma/enums";
import type { SendBlockReason } from "@/lib/consent";
import { escapeHtml } from "@/lib/messaging/email/render";
import { type LinkConfig, unsubscribeLinks } from "@/lib/messaging/email/unsubscribe";
import { enqueueMessage } from "@/lib/messaging/queue";
import { runDueMessages, type WorkerOptions } from "@/lib/messaging/worker";
import { consumeRateLimit } from "@/lib/rate-limit";

import { isReplyWindowOpen } from "./conversations";

/** Leaves room under WhatsApp's 4096 for the name it is sent under. */
export const MAX_REPLY_CHARS = 3500;
/** One number serves every trainer, so one of them must not be able to use it up. */
export const TRAINER_REPLY_LIMIT = { limit: 200, windowMs: 24 * 60 * 60 * 1000 } as const;

export type TrainerReply = {
  clientProfileId: string;
  channel: ChannelType;
  text: string;
  /** Made when the form was drawn, so posting it twice sends once. */
  nonce: string;
};

export type SendDeps = Pick<WorkerOptions, "providers" | "files" | "unsubscribeUrl"> & {
  links: LinkConfig;
};

export type SendResult =
  | { outcome: "sent" | "pending" | "failed" }
  | {
      outcome: "rejected";
      reason:
        | SendBlockReason
        | "WINDOW_CLOSED"
        | "empty"
        | "too-long"
        | "invalid"
        | "not-found"
        | "limit";
    };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function emailContent(businessName: string, text: string, unsubscribeUrl: string) {
  const note = "Replies to this email are not seen in fireup.";
  const e = escapeHtml;
  return {
    subject: `A message from ${businessName}`.replace(/\s+/g, " "),
    body: `${text}\n\n${businessName}\n\n${note}\nUnsubscribe: ${unsubscribeUrl}`,
    html: [
      `<!doctype html><html lang="en"><body style="margin:0;padding:16px;font-family:sans-serif;color:#171717">`,
      `<p style="white-space:pre-line">${e(text)}</p>`,
      `<p>${e(businessName)}</p>`,
      `<p style="font-size:12px;color:#525252">${note} <a href="${e(unsubscribeUrl)}">Unsubscribe</a></p>`,
      `</body></html>`,
    ].join(""),
  };
}

export async function sendTrainerReply(
  prisma: PrismaClient,
  trainerId: string,
  { clientProfileId, channel: type, text: typed, nonce }: TrainerReply,
  deps: SendDeps,
  now: Date = new Date(),
): Promise<SendResult> {
  const rejected = (reason: Extract<SendResult, { outcome: "rejected" }>["reason"]) =>
    ({ outcome: "rejected", reason }) as const;

  // A form posts CRLF.
  const text = typed.replace(/\r\n/g, "\n").trim();
  if (!text) return rejected("empty");
  if (text.length > MAX_REPLY_CHARS) return rejected("too-long");
  if (!UUID.test(nonce) || (type !== "EMAIL" && type !== "WHATSAPP")) return rejected("invalid");

  const client = await prisma.clientProfile.findUnique({
    where: { id: clientProfileId, trainerId },
    select: { userId: true, trainer: { select: { businessName: true } } },
  });
  if (!client) return rejected("not-found");
  const channel = await prisma.channel.findUnique({
    where: { userId_type: { userId: client.userId, type } },
    select: { id: true },
  });
  if (!channel) return rejected("not-found");
  if (type === "WHATSAPP") {
    const open = await isReplyWindowOpen(prisma, clientProfileId, channel.id, now);
    if (!open) return rejected("WINDOW_CLOSED");
  }
  const limit = { scope: "trainer-reply", subject: trainerId, ...TRAINER_REPLY_LIMIT };
  if (!(await consumeRateLimit(prisma, limit, now))) return rejected("limit");

  const { businessName } = client.trainer;
  const content =
    type === "EMAIL"
      ? emailContent(businessName, text, unsubscribeLinks(deps.links, channel.id).page)
      : { body: `*${businessName}*\n${text}` };
  const queued = await enqueueMessage(
    prisma,
    trainerId,
    {
      clientProfileId,
      channelId: channel.id,
      idempotencyKey: `reply:${clientProfileId}:${nonce}`,
      ...content,
    },
    now,
  );
  if (queued.outcome === "blocked") return rejected(queued.reason);
  if (!("message" in queued)) {
    return rejected(queued.outcome === "not-found" ? "not-found" : "invalid");
  }

  const { id } = queued.message;
  try {
    await runDueMessages(prisma, { ...deps, only: [id], now: () => now });
  } catch (error) {
    // Queued: the lease brings it back. The class only, as messages can carry health details.
    console.error(`[inbox] reply not sent yet (${(error as Error).name})`);
  }
  const { status } = await prisma.message.findUniqueOrThrow({
    where: { id },
    select: { status: true },
  });
  if (status === "QUEUED" || status === "SENDING") return { outcome: "pending" };
  const delivered = status === "SENT" || status === "DELIVERED" || status === "READ";
  return { outcome: delivered ? "sent" : "failed" };
}
