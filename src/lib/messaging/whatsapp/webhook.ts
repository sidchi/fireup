/**
 * The Cloud API webhook: delivery statuses, and what clients write. Each inbound message opens
 * the 24-hour window and is handed to `inbound.ts` to store and act on.
 * https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview
 */
import { createHmac, timingSafeEqual } from "node:crypto";

import type { PrismaClient } from "@/generated/prisma/client";

import { type DeliveryReport, recordDeliveryReport } from "../status";
import { type InboundMessage, parseInbound, receiveInbound } from "./inbound";
import { list, object, string as text, time } from "./json";

/** Meta batches events, and documents payloads of up to 3 MB. */
const MAX_BODY_BYTES = 3 * 1024 * 1024;

export type WebhookSecrets = {
  appSecret: string | undefined;
  verifyToken: string | undefined;
  /** When set, events for any other business number are ignored. */
  phoneNumberId: string | undefined;
};

const equal = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

/** `X-Hub-Signature-256` is an HMAC of the raw body, keyed with the Meta app secret. */
export function verifySignature(appSecret: string, signature: string | null, body: string) {
  if (!appSecret || !signature?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(body).digest();
  return equal(Buffer.from(signature.slice("sha256=".length), "hex"), expected);
}

/** The GET Meta makes when the webhook is set up: echo the challenge if the token is ours. */
export function answerVerification(verifyToken: string | undefined, url: string): Response {
  if (!verifyToken) return new Response(null, { status: 503 });
  const query = new URL(url).searchParams;
  const ours =
    query.get("hub.mode") === "subscribe" &&
    equal(Buffer.from(query.get("hub.verify_token") ?? ""), Buffer.from(verifyToken));
  return ours
    ? new Response(query.get("hub.challenge"), { headers: { "Content-Type": "text/plain" } })
    : new Response(null, { status: 403 });
}

export type StatusEvent = {
  providerMessageId: string;
  status: string;
  at: Date;
  /** The idempotency key sent with the message, if Meta echoed it. */
  callbackKey: string | null;
  errorCode: number | null;
};

export type WebhookEvents = { statuses: StatusEvent[]; inbound: InboundMessage[] };

/** Null if the body is not a WhatsApp notification. Entries it cannot read are skipped. */
export function parseEvents(body: string, phoneNumberId?: string): WebhookEvents | null {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return null;
  }
  const root = object(json);
  if (root.object !== "whatsapp_business_account") return null;

  const events: WebhookEvents = { statuses: [], inbound: [] };
  for (const change of list(root.entry).flatMap((entry) => list(entry.changes))) {
    if (change.field !== "messages") continue;
    const value = object(change.value);
    if (phoneNumberId && object(value.metadata).phone_number_id !== phoneNumberId) continue;

    for (const raw of list(value.statuses)) {
      const providerMessageId = text(raw.id);
      const status = text(raw.status);
      const at = time(raw.timestamp);
      if (!providerMessageId || !status || !at) continue;
      const code = list(raw.errors)[0]?.code;
      events.statuses.push({
        providerMessageId,
        status,
        at,
        callbackKey: text(raw.biz_opaque_callback_data),
        errorCode: typeof code === "number" ? code : null,
      });
    }
    for (const raw of list(value.messages)) {
      const message = parseInbound(raw);
      if (message) events.inbound.push(message);
    }
  }
  return events;
}

const REPORTS: Record<string, DeliveryReport> = {
  delivered: "DELIVERED",
  read: "READ",
  failed: "FAILED",
};

/**
 * Safe to repeat and to receive out of order. Returns the replies that have a file still to
 * download.
 */
export async function applyEvents(
  prisma: PrismaClient,
  { statuses, inbound }: WebhookEvents,
  now: Date = new Date(),
  onStored?: (clientProfileId: string) => void,
): Promise<string[]> {
  for (const event of statuses) {
    if (event.callbackKey) {
      // Any status proves Meta took the message, even if the worker never heard so: a lost
      // response, or a report that beat the worker to the database.
      await prisma.message.updateMany({
        where: {
          idempotencyKey: event.callbackKey,
          providerMessageId: null,
          channel: { type: "WHATSAPP" },
        },
        data: {
          status: "SENT",
          providerMessageId: event.providerMessageId,
          sentAt: event.at,
          lastError: null,
          nextAttemptAt: null,
          lockedUntil: null,
        },
      });
    }
    const report = Object.hasOwn(REPORTS, event.status) ? REPORTS[event.status] : undefined;
    if (report) {
      const code = event.errorCode === null ? undefined : `wa-${event.errorCode}`;
      await recordDeliveryReport(prisma, event.providerMessageId, report, code);
    }
  }

  const withMedia: string[] = [];
  // Oldest first, so STOP followed by START in one batch ends opted in.
  for (const message of [...inbound].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    const replyId = await receiveInbound(prisma, message, now, onStored);
    if (replyId) withMedia.push(replyId);
  }
  return withMedia;
}

export type WebhookOptions = {
  now?: Date;
  /** Told which replies have a file to download, so the response need not wait for it. */
  onMedia?: (replyIds: string[]) => void;
  /** Told which conversations got a new reply, to tell their trainers about. */
  onReplies?: (clientProfileIds: string[]) => void;
};

export async function receiveWhatsAppWebhook(
  prisma: PrismaClient,
  { appSecret, phoneNumberId }: WebhookSecrets,
  request: Request,
  { now = new Date(), onMedia, onReplies }: WebhookOptions = {},
): Promise<Response> {
  const answer = (status: number) => new Response(null, { status });
  // Not 2xx, so Meta keeps the event and retries once the secret is set.
  if (!appSecret) return answer(503);
  if (!(Number(request.headers.get("content-length") ?? 0) <= MAX_BODY_BYTES)) return answer(413);
  const body = await request.text();
  if (Buffer.byteLength(body) > MAX_BODY_BYTES) return answer(413);
  const signature = request.headers.get("x-hub-signature-256");
  if (!verifySignature(appSecret, signature, body)) return answer(401);
  const events = parseEvents(body, phoneNumberId);
  if (!events) return answer(400);
  const conversations = new Set<string>();
  const withMedia = await applyEvents(prisma, events, now, (id) => conversations.add(id));
  if (conversations.size > 0) onReplies?.([...conversations]);
  if (withMedia.length > 0) onMedia?.(withMedia);
  return answer(200);
}
