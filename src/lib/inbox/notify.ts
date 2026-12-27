/**
 * Tells a trainer by email that a client has written. The email names nobody and quotes nothing:
 * it is health data, and an inbox or a lock screen is not the place for it.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { app } from "@/lib/app";
import type { Mailer } from "@/lib/mail/mailer";
import { escapeHtml } from "@/lib/messaging/email/render";

/** A conversation left unread is mentioned again, but only after this long. */
export const RENOTIFY_MS = 24 * 60 * 60 * 1000;

export type NotifyOptions = { mailer: Mailer; origin: string; now?: Date };

function email(to: string, url: string) {
  const line = `A client has sent you a message on ${app.name}.`;
  const off = "You can turn these emails off in your inbox.";
  return {
    to,
    subject: `New client message on ${app.name}`,
    text: `${line}\n\nRead it: ${url}\n\n${off}`,
    html: `<p>${line}</p><p><a href="${escapeHtml(url)}">Read it</a></p><p>${off}</p>`,
  };
}

/**
 * One email per conversation until it is read. Claiming `notifiedAt` first means concurrent
 * webhooks send one, and a failed send gives the claim back so the next reply tries again.
 * Returns how many were sent.
 */
export async function notifyTrainers(
  prisma: PrismaClient,
  clientProfileIds: string[],
  { mailer, origin, now = new Date() }: NotifyOptions,
): Promise<number> {
  let sent = 0;
  for (const id of clientProfileIds) {
    const { count } = await prisma.clientProfile.updateMany({
      where: {
        id,
        trainer: { replyEmails: true, user: { suspendedAt: null } },
        replies: { some: { readAt: null } },
        OR: [{ notifiedAt: null }, { notifiedAt: { lte: new Date(now.getTime() - RENOTIFY_MS) } }],
      },
      data: { notifiedAt: now },
    });
    if (count === 0) continue;

    const { trainer } = await prisma.clientProfile.findUniqueOrThrow({
      where: { id },
      select: { trainer: { select: { user: { select: { email: true } } } } },
    });
    const to = trainer.user.email;
    if (!to) continue;
    try {
      await mailer.send(email(to, `${origin}/trainer/inbox/${id}`));
      sent += 1;
    } catch (error) {
      await prisma.clientProfile.updateMany({
        where: { id, notifiedAt: now },
        data: { notifiedAt: null },
      });
      console.error(`[inbox] notification email failed (${(error as Error).name})`);
    }
  }
  return sent;
}

/** `trainerId` must be the signed-in trainer's own. */
export async function setReplyEmails(prisma: PrismaClient, trainerId: string, on: boolean) {
  await prisma.trainerProfile.update({ where: { id: trainerId }, data: { replyEmails: on } });
}
