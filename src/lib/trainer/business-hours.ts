/**
 * Weekly opening hours as wall-clock minutes. Up to two intervals a day covers the usual split
 * of morning and evening sessions. Overnight intervals are not supported.
 */

export type Interval = { weekday: number; startMinute: number; endMinute: number };

/** ISO 8601 order: index 0 is weekday 1. */
export const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export const INTERVALS_PER_DAY = 2;

const DAY_MINUTES = 24 * 60;

export function hoursFieldName(weekday: number, slot: number, edge: "start" | "end"): string {
  return `hours.${weekday}.${slot}.${edge}`;
}

/** "07:30" to 450, or null if it is not a time of day. */
export function parseTime(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** 450 to "07:30". Midnight at the end of a day (1440) is written "00:00", as time inputs do. */
export function formatTime(minute: number): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(minute / 60) % 24)}:${pad(minute % 60)}`;
}

/**
 * Reads one day's form fields. Blank pairs mean closed. An end of "00:00" means midnight at the
 * end of the day. Returns the intervals in time order, or what is wrong with them.
 */
export function parseDay(
  weekday: number,
  field: (name: string) => string,
): { intervals: Interval[] } | { error: string } {
  const intervals: Interval[] = [];
  for (let slot = 0; slot < INTERVALS_PER_DAY; slot++) {
    const start = field(hoursFieldName(weekday, slot, "start"));
    const end = field(hoursFieldName(weekday, slot, "end"));
    if (!start && !end) continue;

    const startMinute = parseTime(start);
    const endMinute = end === "00:00" ? DAY_MINUTES : parseTime(end);
    if (startMinute === null || endMinute === null) {
      return { error: "Give both an opening and a closing time." };
    }
    if (endMinute <= startMinute) return { error: "Closing time must be after opening time." };
    intervals.push({ weekday, startMinute, endMinute });
  }

  intervals.sort((a, b) => a.startMinute - b.startMinute);
  const overlaps = intervals.some(
    (next, i) => i > 0 && next.startMinute < intervals[i - 1]!.endMinute,
  );
  return overlaps ? { error: "These times overlap." } : { intervals };
}

/** One line per weekday, e.g. { day: "Monday", text: "07:00–11:00, 17:00–20:00" }. */
export function describeHours(intervals: readonly Interval[]): { day: string; text: string }[] {
  return WEEKDAYS.map((day, index) => {
    const spans = intervals
      .filter((interval) => interval.weekday === index + 1)
      .sort((a, b) => a.startMinute - b.startMinute)
      .map(({ startMinute, endMinute }) => `${formatTime(startMinute)}–${formatTime(endMinute)}`);
    return { day, text: spans.join(", ") || "Closed" };
  });
}
