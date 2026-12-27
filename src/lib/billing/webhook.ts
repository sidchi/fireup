/** Stripe's webhook: https://docs.stripe.com/webhooks#verify-manually */
import { createHmac, timingSafeEqual } from "node:crypto";

import type { PrismaClient } from "@/generated/prisma/client";

import type { BillingProvider } from "./provider";
import { syncCustomer } from "./sync";

/** How far a delivery's timestamp may be from now, to limit replays. */
export const TOLERANCE_MS = 5 * 60 * 1000;
const MAX_BODY_BYTES = 256 * 1024;

/** Events after which a customer's plan may be different. */
const RELEVANT = new Set([
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  "invoice.paid",
  "invoice.payment_failed",
]);

const hmac = (secret: string, timestamp: string, body: string) =>
  createHmac("sha256", secret).update(`${timestamp}.${body}`).digest();

/** The `Stripe-Signature` value for `body`. The simulator and tests sign with it. */
export function signPayload(secret: string, body: string, now: Date = new Date()): string {
  const timestamp = String(Math.floor(now.getTime() / 1000));
  return `t=${timestamp},v1=${hmac(secret, timestamp, body).toString("hex")}`;
}

export function verifySignature(
  secret: string,
  header: string | null,
  body: string,
  now: Date = new Date(),
): boolean {
  const entries = (header ?? "").split(",").map((entry) => entry.split("="));
  const timestamp = entries.find(([key]) => key === "t")?.[1];
  if (!timestamp) return false;
  if (!(Math.abs(now.getTime() - Number(timestamp) * 1000) <= TOLERANCE_MS)) return false;
  const expected = hmac(secret, timestamp, body);
  // Several while a secret is being rolled; any one will do.
  return entries.some(([key, value = ""]) => {
    const actual = Buffer.from(value, "hex");
    return key === "v1" && actual.length === expected.length && timingSafeEqual(actual, expected);
  });
}

export type BillingEvent = { type: string; customerId: string | null; live: boolean };

export function parseEvent(body: string): BillingEvent | null {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return null;
  }
  const { type, livemode, data } = (json ?? {}) as {
    type?: unknown;
    livemode?: unknown;
    data?: { object?: { customer?: unknown } };
  };
  if (typeof type !== "string") return null;
  const customer = data?.object?.customer;
  return {
    type,
    customerId: typeof customer === "string" ? customer : null,
    live: livemode === true,
  };
}

export type BillingWebhook = { provider: BillingProvider; secret: string };

export async function receiveStripeWebhook(
  prisma: PrismaClient,
  billing: BillingWebhook | null,
  request: Request,
  now: () => Date = () => new Date(),
): Promise<Response> {
  const answer = (status: number) => new Response(null, { status });
  // Not 2xx, so Stripe keeps the event and retries once billing is set up.
  if (!billing) return answer(503);
  if (!(Number(request.headers.get("content-length") ?? 0) <= MAX_BODY_BYTES)) return answer(413);
  const body = await request.text();
  if (Buffer.byteLength(body) > MAX_BODY_BYTES) return answer(413);
  const signature = request.headers.get("stripe-signature");
  if (!verifySignature(billing.secret, signature, body, now())) return answer(401);
  const event = parseEvent(body);
  if (!event) return answer(400);
  // Live events have no business here. Acknowledged, so they are not retried.
  if (event.live || !RELEVANT.has(event.type) || !event.customerId) return answer(200);
  try {
    await syncCustomer(prisma, billing.provider, event.customerId, now);
  } catch (error) {
    console.error(`[billing] sync failed (${(error as Error).name})`);
    return answer(500);
  }
  return answer(200);
}
