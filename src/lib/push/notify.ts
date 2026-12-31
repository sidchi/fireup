/**
 * The two things worth interrupting someone for. Each claims a timestamp before sending, so
 * overlapping runs and concurrent webhooks notify once. A claim is not given back on failure:
 * a missed nudge matters less than a repeated one, and email still carries the news.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { app } from "@/lib/app";

import { REPUSH_MS } from "./policy";
import { pushToUser } from "./send";
import type { PushSender } from "./sender";

/** Tells trainers that a client has written. Returns how many devices were told. */
export async function pushTrainers(
  prisma: PrismaClient,
  sender: PushSender,
  clientProfileIds: string[],
  now: Date = new Date(),
): Promise<number> {
  let sent = 0;
  for (const id of clientProfileIds) {
    const { count } = await prisma.clientProfile.updateMany({
      where: {
        id,
        trainer: { user: { suspendedAt: null, pushSubscriptions: { some: {} } } },
        replies: { some: { readAt: null } },
        OR: [{ pushedAt: null }, { pushedAt: { lte: new Date(now.getTime() - REPUSH_MS) } }],
      },
      data: { pushedAt: now },
    });
    if (count === 0) continue;

    const { trainer } = await prisma.clientProfile.findUniqueOrThrow({
      where: { id },
      select: { trainer: { select: { userId: true } } },
    });
    sent += await pushToUser(prisma, sender, trainer.userId, {
      title: app.name,
      body: "A client has sent you a message.",
      url: `/trainer/inbox/${id}`,
      tag: `reply:${id}`,
    });
  }
  return sent;
}

const PAGE_SIZE = 100;

/**
 * Tells clients that a session has come due. It does not count against the trainer's message
 * allowance and does not depend on email or WhatsApp consent: turning notifications on for a
 * device is its own consent. `since` bounds how late a nudge is still worth sending.
 */
export async function pushDuePlans(
  prisma: PrismaClient,
  sender: PushSender,
  { since, now, deadline }: { since: Date; now: () => Date; deadline: Date },
): Promise<number> {
  const due = await prisma.occurrence.findMany({
    where: {
      status: "SCHEDULED",
      pushedAt: null,
      startsAt: { gt: since, lte: now() },
      session: {
        plan: {
          clientProfile: {
            user: { suspendedAt: null, pushSubscriptions: { some: {} } },
            trainer: { user: { suspendedAt: null } },
          },
        },
      },
    },
    orderBy: { startsAt: "asc" },
    take: PAGE_SIZE,
    select: {
      id: true,
      session: { select: { plan: { select: { clientProfile: { select: { userId: true } } } } } },
    },
  });

  let sent = 0;
  for (const { id, session } of due) {
    // What is left stays unclaimed for the next run.
    if (now() >= deadline) break;
    const { count } = await prisma.occurrence.updateMany({
      where: { id, status: "SCHEDULED", pushedAt: null },
      data: { pushedAt: now() },
    });
    if (count === 0) continue;
    sent += await pushToUser(prisma, sender, session.plan.clientProfile.userId, {
      title: app.name,
      body: "Your plan for today is ready.",
      url: "/client",
      tag: "plan",
    });
  }
  return sent;
}
