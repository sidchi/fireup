import { parseTime } from "@/lib/trainer/business-hours";
import type { FormErrors, FormValues } from "@/lib/trainer/profile-form";

import { addDays, isLocalDate, weekday } from "./local-time";
import { weekdayBit } from "./rule";

export const MAX_INTERVAL_WEEKS = 4;

export type ScheduleInput = {
  frequency: "ONCE" | "WEEKLY";
  startDate: string;
  minute: number;
  weekdays: number;
  intervalWeeks: number;
  untilDate: string | null;
};

export const weekdayField = (day: number) => `weekday.${day}`;

const read = (values: FormValues, name: string) =>
  (Object.hasOwn(values, name) ? values[name]! : "").trim();

/** A date and time from two inputs, as used to set up a schedule and to move one date. */
export function parseDateTime(values: FormValues) {
  const date = read(values, "date");
  const minute = parseTime(read(values, "time"));
  const errors: FormErrors = {};
  if (!isLocalDate(date)) errors.date = "Choose a date.";
  if (minute === null) errors.time = "Choose a time.";
  return { date, minute: minute ?? 0, errors };
}

/**
 * Reads the schedule form. `today` is the date in the client's zone: a start more than a year
 * either side of it is a typing mistake.
 */
export function parseSchedule(
  values: FormValues,
  today: string,
): { ok: true; value: ScheduleInput } | { ok: false; errors: FormErrors } {
  const { date, minute, errors } = parseDateTime(values);
  const frequency = read(values, "frequency");
  if (frequency !== "ONCE" && frequency !== "WEEKLY") errors.frequency = "Choose how often.";
  if (!errors.date && (date < addDays(today, -366) || date > addDays(today, 366))) {
    errors.date = "Choose a date within a year of today.";
  }

  let weekdays = 0;
  let intervalWeeks = 1;
  let untilDate: string | null = null;
  if (frequency === "WEEKLY") {
    for (let day = 1; day <= 7; day++) {
      if (read(values, weekdayField(day))) weekdays |= weekdayBit(day);
    }
    // No day ticked means the day of the week it starts on.
    if (!weekdays && !errors.date) weekdays = weekdayBit(weekday(date));

    intervalWeeks = Number(read(values, "intervalWeeks") || "1");
    if (
      !Number.isInteger(intervalWeeks) ||
      intervalWeeks < 1 ||
      intervalWeeks > MAX_INTERVAL_WEEKS
    ) {
      errors.intervalWeeks = `Choose 1 to ${MAX_INTERVAL_WEEKS} weeks.`;
    }
    untilDate = read(values, "untilDate") || null;
    if (untilDate && (!isLocalDate(untilDate) || untilDate < date)) {
      errors.untilDate = "Choose a date on or after the start, or leave it empty.";
    }
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      frequency: frequency as ScheduleInput["frequency"],
      startDate: date,
      minute,
      weekdays,
      intervalWeeks,
      untilDate,
    },
  };
}
