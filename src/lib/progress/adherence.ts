/**
 * The adherence rules, with no database and no clock: what counts, and what a streak is.
 * See docs/progress.md.
 */
import { addDays, mondayOf } from "@/lib/schedule/local-time";

export const WEEKS_SHOWN = 8;

/** One planned session, on its date where the client is. */
export type PlannedDate = { date: string; done: boolean };

export type Tally = { done: number; due: number };

export type Adherence = {
  last7: Tally;
  last30: Tally;
  /** Planned days in a row, up to now, with every session done. */
  currentStreak: number;
  bestStreak: number;
  /** Monday to Sunday, oldest first, ending with this week. */
  weeks: (Tally & { monday: string })[];
};

/**
 * A session is due once its day is over, or as soon as it is done. Today's open sessions are
 * not missed yet, and later ones are not part of the picture.
 */
const isDue = ({ date, done }: PlannedDate, today: string) =>
  date < today || (date === today && done);

const tally = (dates: PlannedDate[]): Tally => ({
  done: dates.filter(({ done }) => done).length,
  due: dates.length,
});

/** Whole days with something planned, oldest first: true if all of it was done. */
function plannedDays(dates: PlannedDate[], today: string): boolean[] {
  const days = new Map<string, boolean>();
  for (const { date, done } of dates) {
    if (date <= today) days.set(date, done && (days.get(date) ?? true));
  }
  // An unfinished today neither extends a streak nor breaks it.
  if (days.get(today) === false) days.delete(today);
  return [...days].sort(([a], [b]) => a.localeCompare(b)).map(([, complete]) => complete);
}

/** Days with nothing planned are rest days: they neither break a streak nor add to it. */
function streaks(days: boolean[]) {
  let current = 0;
  let best = 0;
  for (const complete of days) {
    current = complete ? current + 1 : 0;
    best = Math.max(best, current);
  }
  return { currentStreak: current, bestStreak: best };
}

/** `dates` are in any order; `today` is "YYYY-MM-DD" where the client is. */
export function summarizeAdherence(dates: PlannedDate[], today: string): Adherence {
  const due = dates.filter((entry) => isDue(entry, today));
  const since = (days: number) => tally(due.filter(({ date }) => date > addDays(today, -days)));
  const thisMonday = mondayOf(today);
  return {
    last7: since(7),
    last30: since(30),
    ...streaks(plannedDays(dates, today)),
    weeks: Array.from({ length: WEEKS_SHOWN }, (_, index) => {
      const monday = addDays(thisMonday, 7 * (index - WEEKS_SHOWN + 1));
      const nextMonday = addDays(monday, 7);
      return { monday, ...tally(due.filter(({ date }) => date >= monday && date < nextMonday)) };
    }),
  };
}

/** Whole per cent, or null when nothing was due. */
export function percent({ done, due }: Tally): number | null {
  return due === 0 ? null : Math.round((done / due) * 100);
}
