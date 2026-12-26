/** Queues the email for one date of a session. The dispatcher (roadmap item 14) calls this. */
import type { PrismaClient } from "@/generated/prisma/client";

import { type EnqueueResult, enqueueMessage } from "../queue";
import { renderPlanEmail } from "./render";
import { type LinkConfig, unsubscribeLinks } from "./unsubscribe";

export type PlanEmailResult =
  EnqueueResult | { outcome: "not-scheduled" } | { outcome: "no-email-channel" };

/**
 * One email per date: once it is queued, later edits to the session or its time do not queue a
 * second one. `trainerId` scopes the lookup, like every trainer operation.
 */
export async function enqueuePlanEmail(
  prisma: PrismaClient,
  trainerId: string,
  occurrenceId: string,
  links: LinkConfig,
  now: Date = new Date(),
): Promise<PlanEmailResult> {
  const occurrence = await prisma.occurrence.findUnique({
    where: { id: occurrenceId, session: { plan: { clientProfile: { trainerId } } } },
    include: {
      session: {
        include: {
          items: { orderBy: { position: "asc" } },
          attachments: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
          plan: {
            include: {
              clientProfile: {
                include: {
                  trainer: true,
                  user: { include: { channels: { where: { type: "EMAIL" } } } },
                },
              },
            },
          },
        },
      },
    },
  });
  if (!occurrence) return { outcome: "not-found" };

  const idempotencyKey = `occurrence:${occurrence.id}:EMAIL`;
  const queued = await prisma.message.findUnique({ where: { idempotencyKey } });
  if (queued) return { outcome: "duplicate", message: queued };
  if (occurrence.status !== "SCHEDULED") return { outcome: "not-scheduled" };

  const { session } = occurrence;
  const { clientProfile } = session.plan;
  const { trainer, user } = clientProfile;
  const [channel] = user.channels;
  if (!channel) return { outcome: "no-email-channel" };

  const { subject, text, html } = renderPlanEmail({
    businessName: trainer.businessName,
    tagline: trainer.tagline,
    brandColor: trainer.brandColor,
    clientName: user.name,
    sessionTitle: session.title,
    startsAt: occurrence.startsAt,
    timeZone: user.timeZone,
    items: session.items,
    // Through sign-in, which then forwards to the file: the link alone grants nothing.
    files: session.attachments.map(({ id, fileName }) => ({
      name: fileName,
      url: `${links.origin}/signin?callbackUrl=${encodeURIComponent(`/api/attachments/${id}`)}`,
    })),
    unsubscribeUrl: unsubscribeLinks(links, channel.id).page,
  });

  return enqueueMessage(
    prisma,
    trainerId,
    {
      clientProfileId: clientProfile.id,
      channelId: channel.id,
      sessionId: session.id,
      idempotencyKey,
      subject,
      body: text,
      html,
    },
    now,
  );
}
