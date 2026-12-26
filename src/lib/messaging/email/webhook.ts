/**
 * Delivery events from Resend: delivered, bounced, complained. Resend signs them with Svix
 * (https://docs.svix.com/receiving/verifying-payloads/how-manual).
 */
import { createHmac, timingSafeEqual } from "node:crypto";

import type { PrismaClient } from "@/generated/prisma/client";
import { optOutChannel } from "@/lib/consent";

import { type DeliveryReport, recordDeliveryReport } from "../status";

/** How far a delivery attempt's timestamp may be from now, to limit replays. */
export const TOLERANCE_MS = 5 * 60 * 1000;
const MAX_BODY_BYTES = 64 * 1024;

export function verifySignature(
  secret: string,
  headers: Headers,
  body: string,
  now: Date = new Date(),
): boolean {
  const id = headers.get("svix-id");
  const timestamp = headers.get("svix-timestamp");
  const signatures = headers.get("svix-signature");
  if (!id || !timestamp || !signatures) return false;
  if (!(Math.abs(now.getTime() - Number(timestamp) * 1000) <= TOLERANCE_MS)) return false;

  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  if (key.length === 0) return false;
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest();
  // Several while a secret is being rotated; any one will do.
  return signatures.split(" ").some((entry) => {
    const [version, signature = ""] = entry.split(",");
    const actual = Buffer.from(signature, "base64");
    return (
      version === "v1" && actual.length === expected.length && timingSafeEqual(actual, expected)
    );
  });
}

export type EmailEvent = {
  type: string;
  at: Date;
  emailId: string;
  to: string[];
  /** Set for email.bounced. */
  bounceType: string | null;
};

export function parseEvent(body: string): EmailEvent | null {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return null;
  }
  const { type, created_at, data } = (json ?? {}) as {
    type?: unknown;
    created_at?: unknown;
    data?: { email_id?: unknown; to?: unknown; bounce?: { type?: unknown } };
  };
  const at = new Date(typeof created_at === "string" ? created_at : Number.NaN);
  if (typeof type !== "string" || Number.isNaN(at.getTime())) return null;
  if (typeof data?.email_id !== "string" || !Array.isArray(data.to)) return null;
  return {
    type,
    at,
    emailId: data.email_id,
    to: data.to.filter((address): address is string => typeof address === "string"),
    bounceType: typeof data.bounce?.type === "string" ? data.bounce.type : null,
  };
}

const REPORTS: Record<string, DeliveryReport> = {
  "email.delivered": "DELIVERED",
  "email.bounced": "FAILED",
  "email.suppressed": "FAILED",
  "email.failed": "FAILED",
};

/**
 * Safe to repeat and to receive out of order. Bounces and complaints are applied to the address,
 * not only the message, so they also count for sign-in mail and for a send not yet recorded.
 */
export async function applyEmailEvent(prisma: PrismaClient, event: EmailEvent): Promise<void> {
  const report = Object.hasOwn(REPORTS, event.type) ? REPORTS[event.type] : undefined;
  if (report) await recordDeliveryReport(prisma, event.emailId, report);

  const address = { type: "EMAIL" as const, address: { in: event.to.map((a) => a.toLowerCase()) } };
  const permanentBounce = event.type === "email.bounced" && event.bounceType === "Permanent";
  if (permanentBounce || event.type === "email.suppressed") {
    await prisma.channel.updateMany({
      // A late retry of an old bounce must not undo a verification made since.
      where: { ...address, bouncedAt: null, verifiedAt: { lt: event.at } },
      data: { bouncedAt: event.at },
    });
  }
  if (event.type === "email.complained") {
    const channels = await prisma.channel.findMany({ where: address, select: { id: true } });
    for (const { id } of channels) await optOutChannel(prisma, id, "SPAM_COMPLAINT");
  }
}

export async function receiveResendWebhook(
  prisma: PrismaClient,
  secret: string | undefined,
  request: Request,
  now: Date = new Date(),
): Promise<Response> {
  const answer = (status: number) => new Response(null, { status });
  // Not 2xx, so Resend keeps the event and retries once the secret is set.
  if (!secret) return answer(503);
  if (!(Number(request.headers.get("content-length") ?? 0) <= MAX_BODY_BYTES)) return answer(413);
  const body = await request.text();
  if (Buffer.byteLength(body) > MAX_BODY_BYTES) return answer(413);
  if (!verifySignature(secret, request.headers, body, now)) return answer(401);
  const event = parseEvent(body);
  if (!event) return answer(400);
  await applyEmailEvent(prisma, event);
  return answer(200);
}
