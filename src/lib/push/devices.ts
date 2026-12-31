/** Which devices each account wants notified. */
import type { PrismaClient } from "@/generated/prisma/client";

import { MAX_DEVICES } from "./policy";
import type { DeviceSubscription } from "./subscription";

/**
 * Safe to repeat. A subscription belongs to the browser, so if someone else signed in on this
 * device before, it moves to whoever is signed in now and stops serving the earlier account.
 */
export async function saveDevice(
  prisma: PrismaClient,
  userId: string,
  { endpoint, p256dh, auth }: DeviceSubscription,
  now: Date = new Date(),
): Promise<void> {
  await prisma.pushSubscription.upsert({
    where: { endpoint },
    create: { userId, endpoint, p256dh, auth, createdAt: now, updatedAt: now },
    update: { userId, p256dh, auth, updatedAt: now },
  });
  const surplus = await prisma.pushSubscription.findMany({
    where: { userId },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    skip: MAX_DEVICES,
    select: { id: true },
  });
  if (surplus.length) {
    await prisma.pushSubscription.deleteMany({ where: { id: { in: surplus.map((s) => s.id) } } });
  }
}

/** Only the account's own: knowing another device's endpoint must not be enough to remove it. */
export async function removeDevice(
  prisma: PrismaClient,
  userId: string,
  endpoint: string,
): Promise<void> {
  await prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
}
