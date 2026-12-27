/**
 * Schedules and the dates they produce. As in the plan builder, every function takes the
 * trainer's id from the session cookie and puts it in the query.
 *
 * Three rules keep dates predictable:
 * - a date that has passed is history, and nothing here changes it;
 * - a date the trainer skipped is never brought back by changing the schedule;
 * - `slotDate` is unique per session, so writing dates again can never duplicate one.
 */
import type { Prisma, PrismaClient, Schedule } from "@/generated/prisma/client";
import { ownSession } from "@/lib/plan/plans";

import type { ScheduleInput } from "./forms";
import { toInstant, toLocal } from "./local-time";
import { horizon, type Rule, upcomingSlots } from "./rule";

export type SaveResult = "saved" | "not-found" | "no-dates" | "date-taken";

const ownOccurrence = (trainerId: string) => ({ session: ownSession(trainerId) });

/** The session's rule, its client's zone, and its dates from `now` on. */
export async function findSchedule(
  prisma: PrismaClient,
  trainerId: string,
  sessionId: string,
  now: Date,
) {
  const session = await prisma.session.findUnique({
    where: { id: sessionId, ...ownSession(trainerId) },
    select: {
      schedule: true,
      plan: { select: { clientProfile: { select: { user: { select: { timeZone: true } } } } } },
      occurrences: { where: { startsAt: { gt: now } }, orderBy: { startsAt: "asc" } },
    },
  });
  if (!session) return null;
  return {
    rule: session.schedule,
    clientTimeZone: session.plan.clientProfile.user.timeZone,
    upcoming: session.occurrences,
  };
}

/**
 * Creates or replaces a session's schedule. Upcoming dates are written again from the new rule,
 * replacing any that were moved; skipped ones stay skipped.
 */
export async function saveSchedule(
  prisma: PrismaClient,
  trainerId: string,
  sessionId: string,
  input: ScheduleInput,
  now: Date,
): Promise<SaveResult> {
  return prisma.$transaction(async (tx): Promise<SaveResult> => {
    const session = await tx.session.findUnique({
      where: { id: sessionId, ...ownSession(trainerId) },
      select: {
        plan: { select: { clientProfile: { select: { user: { select: { timeZone: true } } } } } },
        occurrences: { select: { slotDate: true, startsAt: true, status: true } },
      },
    });
    if (!session) return "not-found";

    const rule: Rule = { ...input, timeZone: session.plan.clientProfile.user.timeZone };
    const slots = upcomingSlots(rule, now);
    const replaced = (o: { startsAt: Date; status: string }) =>
      o.startsAt > now && o.status === "SCHEDULED";
    const kept = new Set(session.occurrences.filter((o) => !replaced(o)).map((o) => o.slotDate));
    const fresh = slots.filter((slot) => !kept.has(slot.slotDate));

    if (input.frequency === "ONCE") {
      if (slots.length === 0) return "no-dates";
      if (fresh.length === 0) return "date-taken";
    } else if (input.untilDate && input.untilDate <= horizon(rule, now) && slots.length === 0) {
      // Past the horizon, an empty list only means the dates are not written yet.
      return "no-dates";
    }

    // The schedule first: its row lock makes a concurrent top-up wait, then see the new revision.
    await tx.schedule.upsert({
      where: { sessionId },
      create: { ...rule, sessionId },
      update: { ...rule, revision: { increment: 1 } },
    });
    await tx.occurrence.deleteMany({
      where: { sessionId, startsAt: { gt: now }, status: "SCHEDULED" },
    });
    await tx.occurrence.createMany({ data: fresh.map((slot) => ({ ...slot, sessionId })) });
    return "saved";
  });
}

/** Removes the rule and every date still to come. Past dates, and any already done, stay. */
export async function stopSchedule(
  prisma: PrismaClient,
  trainerId: string,
  sessionId: string,
  now: Date,
): Promise<void> {
  const session = { id: sessionId, ...ownSession(trainerId) };
  await prisma.$transaction([
    prisma.schedule.deleteMany({ where: { session } }),
    prisma.occurrence.deleteMany({
      where: { session, startsAt: { gt: now }, status: { not: "COMPLETED" } },
    }),
  ]);
}

async function topUp(prisma: PrismaClient, schedule: Schedule, now: Date): Promise<number> {
  const slots = upcomingSlots(schedule, now);
  if (slots.length === 0) return 0;
  return prisma.$transaction(async (tx) => {
    // Fails to match if the rule was saved or removed since it was read.
    const { count } = await tx.schedule.updateMany({
      where: { id: schedule.id, revision: schedule.revision },
      data: { revision: schedule.revision },
    });
    if (count === 0) return 0;
    const existing = await tx.occurrence.findMany({
      where: {
        sessionId: schedule.sessionId,
        slotDate: { in: slots.map((slot) => slot.slotDate) },
      },
      select: { slotDate: true },
    });
    const taken = new Set(existing.map((o) => o.slotDate));
    const missing = slots.filter((slot) => !taken.has(slot.slotDate));
    if (missing.length === 0) return 0;
    await tx.occurrence.createMany({
      data: missing.map((slot) => ({ ...slot, sessionId: schedule.sessionId })),
    });
    return missing.length;
  });
}

async function extendWhere(
  prisma: PrismaClient,
  where: Prisma.ScheduleWhereInput,
  now: Date,
): Promise<number> {
  const schedules = await prisma.schedule.findMany({
    where: { ...where, frequency: "WEEKLY" },
  });
  let added = 0;
  for (const schedule of schedules) {
    try {
      added += await topUp(prisma, schedule, now);
    } catch (error) {
      // Another request wrote the same date first, which is the result we wanted.
      if ((error as { code?: string }).code !== "P2002") throw error;
    }
  }
  return added;
}

/**
 * Moves the window of written dates forward for one trainer's weekly schedules, and returns how
 * many were added. Safe to call at any time.
 */
export function extendSchedules(
  prisma: PrismaClient,
  trainerId: string,
  now: Date,
): Promise<number> {
  return extendWhere(prisma, { session: ownSession(trainerId) }, now);
}

/** The same for every trainer. Only the dispatcher calls this: no request from a person may. */
export function extendAllSchedules(prisma: PrismaClient, now: Date): Promise<number> {
  return extendWhere(prisma, {}, now);
}

export type ChangeResult = { sessionId: string; changed: boolean } | null;

/** Skips an upcoming date, or restores a skipped one. Null if it is not this trainer's. */
export async function setSkipped(
  prisma: PrismaClient,
  trainerId: string,
  occurrenceId: string,
  skipped: boolean,
  now: Date,
): Promise<ChangeResult> {
  const where = { id: occurrenceId, ...ownOccurrence(trainerId) };
  const found = await prisma.occurrence.findUnique({ where, select: { sessionId: true } });
  if (!found) return null;
  const { count } = await prisma.occurrence.updateMany({
    where: { ...where, startsAt: { gt: now }, status: skipped ? "SCHEDULED" : "SKIPPED" },
    data: { status: skipped ? "SKIPPED" : "SCHEDULED" },
  });
  return { sessionId: found.sessionId, changed: count > 0 };
}

/**
 * Moves one upcoming date to another day or time, in the schedule's zone (the client's zone for
 * a date with no schedule left). Both the old and the new time must be in the future.
 */
export async function moveOccurrence(
  prisma: PrismaClient,
  trainerId: string,
  occurrenceId: string,
  to: { date: string; minute: number },
  now: Date,
): Promise<ChangeResult> {
  const where = { id: occurrenceId, ...ownOccurrence(trainerId) };
  const found = await prisma.occurrence.findUnique({
    where,
    select: {
      sessionId: true,
      session: {
        select: {
          schedule: { select: { timeZone: true } },
          plan: { select: { clientProfile: { select: { user: { select: { timeZone: true } } } } } },
        },
      },
    },
  });
  if (!found) return null;
  const { schedule, plan } = found.session;
  const startsAt = toInstant(
    to.date,
    to.minute,
    schedule?.timeZone ?? plan.clientProfile.user.timeZone,
  );
  if (startsAt <= now) return { sessionId: found.sessionId, changed: false };
  const { count } = await prisma.occurrence.updateMany({
    where: { ...where, startsAt: { gt: now }, status: "SCHEDULED" },
    data: { startsAt, moved: true },
  });
  return { sessionId: found.sessionId, changed: count > 0 };
}

/** One week of a trainer's dates, Monday to Sunday in their own zone, oldest first. */
export function listWeek(
  prisma: PrismaClient,
  trainerId: string,
  { monday, nextMonday, timeZone }: { monday: string; nextMonday: string; timeZone: string },
  clientId?: string,
) {
  return prisma.occurrence.findMany({
    where: {
      session: { plan: { clientProfile: { trainerId, id: clientId } } },
      startsAt: {
        gte: toInstant(monday, 0, timeZone),
        lt: toInstant(nextMonday, 0, timeZone),
      },
    },
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    include: {
      session: {
        select: {
          id: true,
          title: true,
          schedule: { select: { timeZone: true } },
          plan: {
            select: {
              clientProfile: { select: { user: { select: { name: true, timeZone: true } } } },
            },
          },
        },
      },
    },
  });
}

/** The date of `instant` for someone in `timeZone`, for grouping a calendar by day. */
export const dayOf = (instant: Date, timeZone: string) => toLocal(instant, timeZone).date;
