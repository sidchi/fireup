/** Adherence read from the dates that were planned and ticked off. */
import type { PrismaClient } from "@/generated/prisma/client";
import { addDays, toInstant, toLocal } from "@/lib/schedule/local-time";

import { type Adherence, summarizeAdherence } from "./adherence";
import { type Actor, ownProfile } from "./measurements";

/** How far back adherence looks, and so the longest streak it can report. */
export const LOOKBACK_DAYS = 365;

/**
 * For a client, over every trainer they have; for a trainer, over their own plans for one
 * client. `timeZone` is the client's in both cases.
 */
export async function getAdherence(
  prisma: PrismaClient,
  actor: Actor,
  { timeZone, clientProfileId }: { timeZone: string; clientProfileId?: string },
  now: Date = new Date(),
): Promise<Adherence> {
  const today = toLocal(now, timeZone).date;
  const occurrences = await prisma.occurrence.findMany({
    where: {
      // Skipped dates were never asked of the client.
      status: { not: "SKIPPED" },
      startsAt: {
        gte: toInstant(addDays(today, -LOOKBACK_DAYS), 0, timeZone),
        lt: toInstant(addDays(today, 1), 0, timeZone),
      },
      session: { plan: { clientProfile: { id: clientProfileId, ...ownProfile(actor) } } },
    },
    select: { startsAt: true, status: true },
  });
  return summarizeAdherence(
    occurrences.map(({ startsAt, status }) => ({
      date: toLocal(startsAt, timeZone).date,
      done: status === "COMPLETED",
    })),
    today,
  );
}
