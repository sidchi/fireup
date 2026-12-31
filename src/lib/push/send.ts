/** Delivering one notification to every device an account has. */
import type { PrismaClient } from "@/generated/prisma/client";

import type { Notification, PushSender } from "./sender";

/**
 * Best effort: push is a nudge on top of email and WhatsApp, so a failure is logged and not
 * retried. Returns how many devices took it.
 */
export async function pushToUser(
  prisma: PrismaClient,
  sender: PushSender,
  userId: string,
  notification: Notification,
): Promise<number> {
  const devices = await prisma.pushSubscription.findMany({
    where: { userId, user: { suspendedAt: null } },
  });
  const results = await Promise.all(
    devices.map(async (device) => {
      try {
        const result = await sender.send(device, notification);
        if (result === "gone") {
          await prisma.pushSubscription.deleteMany({ where: { id: device.id } });
        }
        return result === "sent" ? 1 : 0;
      } catch (error) {
        // The class only: the message could quote the endpoint.
        console.error(`[push] send failed (${(error as Error).name})`);
        return 0;
      }
    }),
  );
  return results.reduce<number>((total, n) => total + n, 0);
}
