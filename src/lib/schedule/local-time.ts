/**
 * Calendar dates and wall-clock times in named zones, on top of `Intl` (no date library).
 * A date is "YYYY-MM-DD"; a time of day is minutes after midnight.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

const parts = (date: string) => date.split("-").map(Number) as [number, number, number];

/** Midnight of `date` as if it were UTC. Only for calendar arithmetic. */
const utcDay = (date: string) => {
  const [year, month, day] = parts(date);
  return Date.UTC(year, month - 1, day);
};

const fromUtcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** True for a real calendar date: "2026-02-29" is not one. */
export function isLocalDate(value: string): boolean {
  return /^(19|20)\d\d-\d\d-\d\d$/.test(value) && fromUtcDay(utcDay(value)) === value;
}

export function addDays(date: string, days: number): string {
  return fromUtcDay(utcDay(date) + days * DAY_MS);
}

/** Whole days from `from` to `to`; negative if `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return (utcDay(to) - utcDay(from)) / DAY_MS;
}

/** ISO 8601: 1 is Monday, 7 is Sunday. */
export function weekday(date: string): number {
  return new Date(utcDay(date)).getUTCDay() || 7;
}

export function mondayOf(date: string): string {
  return addDays(date, 1 - weekday(date));
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function wallClock(instant: number, timeZone: string) {
  let format = formatters.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
    formatters.set(timeZone, format);
  }
  const fields = Object.fromEntries(
    format.formatToParts(instant).map(({ type, value }) => [type, value]),
  );
  return {
    date: `${fields.year}-${fields.month}-${fields.day}`,
    minute: Number(fields.hour) * 60 + Number(fields.minute),
  };
}

/** The date and time a clock in `timeZone` shows at `instant`. */
export function toLocal(instant: Date, timeZone: string): { date: string; minute: number } {
  return wallClock(instant.getTime(), timeZone);
}

/** Zone offset in milliseconds at a whole-minute instant. */
function offsetAt(instant: number, timeZone: string): number {
  const { date, minute } = wallClock(instant, timeZone);
  return utcDay(date) + minute * 60_000 - instant;
}

/**
 * The instant a clock in `timeZone` shows `minute` on `date`. Clock changes make some times
 * ambiguous and others impossible; this follows the usual calendar convention:
 *
 * - a time that happens twice (clocks go back) means the first;
 * - a time that never happens (clocks go forward) moves forward by the size of the jump.
 */
export function toInstant(date: string, minute: number, timeZone: string): Date {
  const asUtc = utcDay(date) + minute * 60_000;
  // No zone changes its offset twice within two days, so these cover both sides of a change.
  const before = offsetAt(asUtc - DAY_MS, timeZone);
  const after = offsetAt(asUtc + DAY_MS, timeZone);
  const matches = [asUtc - before, asUtc - after].filter(
    (candidate) => offsetAt(candidate, timeZone) === asUtc - candidate,
  );
  return new Date(matches.length > 0 ? Math.min(...matches) : asUtc - before);
}

/** E.g. "Mon 5 Jan, 07:00". */
export function formatInstant(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(instant);
}

/** E.g. "Monday 5 January". */
export function formatDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(utcDay(date));
}

/** 450 to "07:30". */
export function formatTimeOfDay(minute: number): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
}
