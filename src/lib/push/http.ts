/** The HTTP side of saving and removing a device, apart from the route so it can be tested. */
import type { PrismaClient } from "@/generated/prisma/client";
import { consumeRateLimit } from "@/lib/rate-limit";

import { removeDevice, saveDevice } from "./devices";
import { SUBSCRIBE_LIMIT } from "./policy";
import { parseSubscription } from "./subscription";

const headers = { "Cache-Control": "no-store" };
const reply = (status: number, error?: string) =>
  error ? Response.json({ error }, { status, headers }) : new Response(null, { status, headers });

const body = (request: Request): Promise<unknown> => request.json().catch(() => null);

export async function handleSubscribe(
  prisma: PrismaClient,
  userId: string,
  request: Request,
  now: Date = new Date(),
): Promise<Response> {
  const limit = { scope: "push-subscribe", subject: userId, ...SUBSCRIBE_LIMIT };
  if (!(await consumeRateLimit(prisma, limit, now))) return reply(429, "too_many_requests");
  const subscription = parseSubscription(await body(request));
  if (!subscription) return reply(400, "invalid_subscription");
  await saveDevice(prisma, userId, subscription, now);
  return reply(204);
}

export async function handleUnsubscribe(
  prisma: PrismaClient,
  userId: string,
  request: Request,
): Promise<Response> {
  const input = (await body(request)) as { endpoint?: unknown } | null;
  if (typeof input?.endpoint !== "string") return reply(400, "invalid_subscription");
  await removeDevice(prisma, userId, input.endpoint);
  return reply(204);
}
