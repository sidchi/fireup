/**
 * Reading and writing measurements. Each function takes the signed-in person's own id (the
 * client's user id, or the trainer's profile id) and puts it in the query, so another
 * relationship looks exactly like one that does not exist.
 */
import type { Measurement, PrismaClient } from "@/generated/prisma/client";
import type { MeasurementMetric, MeasurementSource } from "@/generated/prisma/enums";

import { METRICS, type MeasurementInput } from "./measurement-forms";

/** The newest rows read for one relationship: a year of weekly entries, several times over. */
const HISTORY_LIMIT = 1000;

export type Actor = { role: "CLIENT"; userId: string } | { role: "TRAINER"; trainerId: string };

/** The condition every query here carries: only the actor's own relationships. */
export const ownProfile = (actor: Actor) =>
  actor.role === "CLIENT" ? { userId: actor.userId } : { trainerId: actor.trainerId };

export type SaveResult = "saved" | "not-found" | "client-recorded";

const isDuplicate = (error: unknown) => (error as { code?: string }).code === "P2002";

/**
 * Saves a day's values, all or none. A value already there for that day is replaced, except
 * that a trainer never overwrites what the client entered.
 */
export async function saveMeasurements(
  prisma: PrismaClient,
  actor: Actor,
  clientProfileId: string,
  { date, values }: MeasurementInput,
): Promise<SaveResult> {
  const profile = await prisma.clientProfile.findUnique({
    where: { id: clientProfileId, ...ownProfile(actor) },
    select: { id: true },
  });
  if (!profile) return "not-found";
  const recordedBy: MeasurementSource = actor.role;

  try {
    await prisma.$transaction(async (tx) => {
      for (const { metric, valueTenths } of values) {
        const key = { clientProfileId, metric, date };
        const data = { valueTenths, recordedBy };
        if (actor.role === "CLIENT") {
          await tx.measurement.upsert({
            where: { clientProfileId_metric_date: key },
            create: { ...key, ...data },
            update: data,
          });
          continue;
        }
        const { count } = await tx.measurement.updateMany({
          where: { ...key, recordedBy: "TRAINER" },
          data,
        });
        // If the day is taken by the client's own entry, the unique key refuses this.
        if (count === 0) await tx.measurement.create({ data: { ...key, ...data } });
      }
    });
  } catch (error) {
    if (actor.role === "TRAINER" && isDuplicate(error)) return "client-recorded";
    throw error;
  }
  return "saved";
}

/**
 * A client may delete anything about themselves; a trainer only what a trainer recorded.
 * False if nothing was deleted.
 */
export async function deleteMeasurement(
  prisma: PrismaClient,
  actor: Actor,
  id: string,
): Promise<boolean> {
  const { count } = await prisma.measurement.deleteMany({
    where: {
      id,
      clientProfile: ownProfile(actor),
      recordedBy: actor.role === "TRAINER" ? "TRAINER" : undefined,
    },
  });
  return count > 0;
}

export type MetricSeries = {
  metric: MeasurementMetric;
  label: string;
  unit: string;
  /** Oldest first, and never empty. */
  points: Pick<Measurement, "id" | "date" | "valueTenths" | "recordedBy">[];
};

/** Each measured metric of one relationship, in the order of `METRICS`. */
export async function listSeries(
  prisma: PrismaClient,
  actor: Actor,
  clientProfileId: string,
): Promise<MetricSeries[]> {
  const rows = await prisma.measurement.findMany({
    where: { clientProfileId, clientProfile: ownProfile(actor) },
    orderBy: [{ date: "desc" }, { metric: "asc" }],
    take: HISTORY_LIMIT,
    select: { id: true, metric: true, date: true, valueTenths: true, recordedBy: true },
  });
  rows.reverse();
  return METRICS.flatMap(({ metric, label, unit }) => {
    const points = rows.filter((row) => row.metric === metric);
    return points.length > 0 ? [{ metric, label, unit, points }] : [];
  });
}

/** 725 to "72.5". */
export const formatTenths = (tenths: number) => (tenths / 10).toFixed(1);

/** "+1.2 kg", "−0.5 cm" or "no change", from the first value to the latest. */
export function describeChange({ points, unit }: MetricSeries): string {
  const delta = points.at(-1)!.valueTenths - points[0]!.valueTenths;
  if (delta === 0) return "no change";
  return `${delta > 0 ? "+" : "−"}${formatTenths(Math.abs(delta))} ${unit}`;
}
