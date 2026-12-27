import { describe, expect, it } from "vitest";

import { percent, type PlannedDate, summarizeAdherence } from "./adherence";

/** A Wednesday; its week began on Monday the 12th. */
const TODAY = "2026-01-14";

const done = (date: string): PlannedDate => ({ date, done: true });
const open = (date: string): PlannedDate => ({ date, done: false });

describe("summarizeAdherence", () => {
  it("has nothing to say when nothing was planned", () => {
    const summary = summarizeAdherence([], TODAY);

    expect(summary).toMatchObject({
      last7: { done: 0, due: 0 },
      last30: { done: 0, due: 0 },
      currentStreak: 0,
      bestStreak: 0,
    });
    expect(summary.weeks).toHaveLength(8);
    expect(summary.weeks[0]!.monday).toBe("2025-11-24");
    expect(summary.weeks[7]!.monday).toBe("2026-01-12");
  });

  it("counts today's session only once it is done", () => {
    expect(summarizeAdherence([open(TODAY)], TODAY).last7).toEqual({ done: 0, due: 0 });
    expect(summarizeAdherence([done(TODAY)], TODAY).last7).toEqual({ done: 1, due: 1 });
  });

  it("ignores later dates", () => {
    const summary = summarizeAdherence([open("2026-01-15")], TODAY);

    expect(summary.last30).toEqual({ done: 0, due: 0 });
    expect(summary.weeks[7]).toMatchObject({ done: 0, due: 0 });
  });

  it("takes seven and thirty days including today", () => {
    const summary = summarizeAdherence(
      [done("2026-01-08"), open("2026-01-07"), done("2025-12-16"), done("2025-12-15")],
      TODAY,
    );

    expect(summary.last7).toEqual({ done: 1, due: 1 });
    expect(summary.last30).toEqual({ done: 2, due: 3 });
  });

  it("files each date under its Monday-to-Sunday week", () => {
    const { weeks } = summarizeAdherence(
      [done("2026-01-05"), open("2026-01-11"), done("2026-01-12")],
      TODAY,
    );

    expect(weeks.slice(-2)).toEqual([
      { monday: "2026-01-05", done: 1, due: 2 },
      { monday: "2026-01-12", done: 1, due: 1 },
    ]);
  });
});

describe("streaks", () => {
  const streaks = (dates: PlannedDate[]) => {
    const { currentStreak, bestStreak } = summarizeAdherence(dates, TODAY);
    return [currentStreak, bestStreak];
  };

  it("carries over rest days", () => {
    expect(streaks([done("2026-01-02"), done("2026-01-06"), done("2026-01-13")])).toEqual([3, 3]);
  });

  it("breaks on a missed day and remembers the best run", () => {
    expect(
      streaks([done("2026-01-05"), done("2026-01-06"), open("2026-01-07"), done("2026-01-08")]),
    ).toEqual([1, 2]);
  });

  it("needs every session of a day", () => {
    expect(streaks([done("2026-01-12"), done("2026-01-13"), open("2026-01-13")])).toEqual([0, 1]);
  });

  it("neither counts nor breaks on an unfinished today", () => {
    expect(streaks([done("2026-01-13"), done(TODAY), open(TODAY)])).toEqual([1, 1]);
    expect(streaks([done("2026-01-13"), done(TODAY)])).toEqual([2, 2]);
  });

  it("does not depend on the order it is given", () => {
    expect(streaks([done("2026-01-13"), open("2026-01-06"), done("2026-01-12")])).toEqual([2, 2]);
  });
});

describe("percent", () => {
  it("rounds, and has no figure for nothing due", () => {
    expect(percent({ done: 2, due: 3 })).toBe(67);
    expect(percent({ done: 0, due: 0 })).toBeNull();
  });
});
