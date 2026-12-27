/** Queues the WhatsApp messages for one date of a session. The dispatcher (item 14) calls this. */
import type { PrismaClient } from "@/generated/prisma/client";

import { findPlanOccurrence } from "../plan-occurrence";
import { type EnqueueResult, enqueueMessage } from "../queue";
import { renderPlanWhatsApp, templateParam } from "./render";
import { isWhatsAppImage } from "./templates";

export type PlanWhatsAppResult =
  EnqueueResult | { outcome: "not-scheduled" } | { outcome: "no-whatsapp-channel" };

/** Files are due just after the plan, so the text normally arrives first. */
const FILE_DELAY_MS = 1000;

/**
 * One plan message per date, plus one per attached file. The plan message is queued last and
 * marks the date as done: a run that stops halfway is completed by the next one, and once it
 * exists, later edits queue nothing new.
 */
export async function enqueuePlanWhatsApp(
  prisma: PrismaClient,
  trainerId: string,
  occurrenceId: string,
  now: Date = new Date(),
): Promise<PlanWhatsAppResult> {
  const occurrence = await findPlanOccurrence(prisma, trainerId, occurrenceId, "WHATSAPP");
  if (!occurrence) return { outcome: "not-found" };

  const idempotencyKey = `occurrence:${occurrence.id}:WHATSAPP`;
  const queued = await prisma.message.findUnique({ where: { idempotencyKey } });
  if (queued) return { outcome: "duplicate", message: queued };
  if (occurrence.status !== "SCHEDULED") return { outcome: "not-scheduled" };

  const { session } = occurrence;
  const { clientProfile } = session.plan;
  const { trainer, user } = clientProfile;
  const [channel] = user.channels;
  if (!channel) return { outcome: "no-whatsapp-channel" };

  const to = { clientProfileId: clientProfile.id, channelId: channel.id, sessionId: session.id };

  for (const file of session.attachments) {
    const fileKey = `${idempotencyKey}:file:${file.id}`;
    // Queued by an earlier, interrupted run. The session title may have changed since.
    if (await prisma.message.findUnique({ where: { idempotencyKey: fileKey } })) continue;
    const result = await enqueueMessage(
      prisma,
      trainerId,
      {
        ...to,
        idempotencyKey: fileKey,
        body: file.fileName,
        mediaAttachmentId: file.id,
        template: {
          name: isWhatsAppImage(file.contentType) ? "fireup_plan_image" : "fireup_plan_document",
          params: [templateParam(session.title, 80), templateParam(trainer.businessName, 60)],
        },
      },
      new Date(now.getTime() + FILE_DELAY_MS),
    );
    // Blocked or refused for one file means the same for all of them and for the plan.
    if (result.outcome !== "queued" && result.outcome !== "duplicate") return result;
  }

  const { text, template } = renderPlanWhatsApp({
    businessName: trainer.businessName,
    clientName: user.name,
    sessionTitle: session.title,
    startsAt: occurrence.startsAt,
    timeZone: user.timeZone,
    items: session.items,
  });
  return enqueueMessage(prisma, trainerId, { ...to, idempotencyKey, body: text, template }, now);
}
