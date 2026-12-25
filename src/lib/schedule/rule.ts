/** Turns a schedule rule into dates. Pure: no database, and the clock is passed in. */
import type { ScheduleFrequency } from "@/generated/prisma/enums";

import { addDays, daysBetween, mondayOf, toInstant, toLocal, weekday } from "./local-time";

export type Rule = {
  frequency: ScheduleFrequency;
  timeZone: string;
  startDate: string;
  minute: number;
  weekdays: number;
  intervalWeeks: number;
  untilDate: string | null;
};

export type Slot = { slotDate: string; startsAt: Date };

/** How far ahead weekly dates are written. */
export const HORIZON_DAYS = 56;

export const weekdayBit = (day: number) => 1 << (day - 1);

/** The last date to write dates up to, seen from `now` in the rule's zone. */
export function horizon(rule: Pick<Rule, "timeZone">, now: Date): string {
  return addDays(toLocal(now, rule.timeZone).date, HORIZON_DAYS);
}

/**
 * The dates after `now` that the rule produces, oldest first. A one-off is returned however far
 * ahead it is; a weekly rule stops at the horizon.
 */
export function upcomingSlots(rule: Rule, now: Date): Slot[] {
  const slot = (slotDate: string): Slot => ({
    slotDate,
    startsAt: toInstant(slotDate, rule.minute, rule.timeZone),
  });
  if (rule.frequency === "ONCE") return [slot(rule.startDate)].filter((s) => s.startsAt > now);

  const end = horizon(rule, now);
  const last = rule.untilDate && rule.untilDate < end ? rule.untilDate : end;
  // Yesterday, because a time near midnight can be pushed past it by a clock change.
  const yesterday = addDays(toLocal(now, rule.timeZone).date, -1);
  const firstMonday = mondayOf(rule.startDate);

  const slots: Slot[] = [];
  for (
    let date = rule.startDate > yesterday ? rule.startDate : yesterday;
    date <= last;
    date = addDays(date, 1)
  ) {
    const week = daysBetween(firstMonday, mondayOf(date)) / 7;
    if (week % rule.intervalWeeks !== 0) continue;
    if (!(rule.weekdays & weekdayBit(weekday(date)))) continue;
    const next = slot(date);
    if (next.startsAt > now) slots.push(next);
  }
  return slots;
}
