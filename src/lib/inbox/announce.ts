/**
 * Tells the trainers of these relationships that a client has written, by every means they have
 * on. Runs after the response is sent, and one channel failing does not stop the other.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { createMailer } from "@/lib/mail/create";
import { appOrigin } from "@/lib/origin";
import { pushTrainers } from "@/lib/push/notify";
import { createPush } from "@/lib/push/sender";

import { notifyTrainers } from "./notify";

export async function announceReplies(
  prisma: PrismaClient,
  env: Record<string, string | undefined>,
  clientProfileIds: string[],
): Promise<void> {
  const attempts = await Promise.allSettled([
    (async () => {
      const options = { mailer: createMailer(env), origin: appOrigin(env) };
      await notifyTrainers(prisma, clientProfileIds, options);
    })(),
    (async () => {
      const push = createPush(env);
      if (push) await pushTrainers(prisma, push.sender, clientProfileIds);
    })(),
  ]);
  for (const attempt of attempts) {
    if (attempt.status === "rejected") {
      // The class only: messages can carry health details.
      console.error(`[inbox] trainer notification failed (${(attempt.reason as Error).name})`);
    }
  }
}
