import { describe, expect, it } from "vitest";

import { horizon, type Rule, upcomingSlots, weekdayBit } from "./rule";

const NOW = new Date("2026-03-02T12:00:00Z"); // a Monday

const weekly: Rule = {
  frequency: "WEEKLY",
  timeZone: "Europe/London",
  startDate: "2026-03-02",
  minute: 7 * 60,
  weekdays: weekdayBit(1) | weekdayBit(4),
  intervalWeeks: 1,
  untilDate: null,
};

const dates = (rule: Rule, now = NOW) => upcomingSlots(rule, now).map((slot) => slot.slotDate);

describe("upcomingSlots", () => {
  it("lists the chosen weekdays from now to the horizon, skipping times already past", () => {
    const slots = dates(weekly);
    // 07:00 today has gone.
    expect(slots.slice(0, 3)).toEqual(["2026-03-05", "2026-03-09", "2026-03-12"]);
    expect(horizon(weekly, NOW)).toBe("2026-04-27");
    expect(slots.at(-1)).toBe("2026-04-27");
    expect(slots).toHaveLength(16);
  });

  it("keeps the wall-clock time when clocks change", () => {
    const times = upcomingSlots(weekly, NOW).map((slot) => slot.startsAt.toISOString());
    expect(times).toContain("2026-03-26T07:00:00.000Z");
    expect(times).toContain("2026-03-30T06:00:00.000Z");
  });

  it("counts alternate weeks from the week of the start date", () => {
    // Starts on a Thursday: that week's Monday is in the pattern but before the start.
    const rule = { ...weekly, startDate: "2026-03-05", intervalWeeks: 2 };
    expect(dates(rule).slice(0, 3)).toEqual(["2026-03-05", "2026-03-16", "2026-03-19"]);
  });

  it("stops after the last date", () => {
    expect(dates({ ...weekly, untilDate: "2026-03-09" })).toEqual(["2026-03-05", "2026-03-09"]);
    expect(dates({ ...weekly, untilDate: "2026-03-02" })).toEqual([]);
  });

  it("returns a one-off even beyond the horizon, but never in the past", () => {
    const once: Rule = { ...weekly, frequency: "ONCE", weekdays: 0, startDate: "2026-09-01" };
    expect(dates(once)).toEqual(["2026-09-01"]);
    expect(dates({ ...once, startDate: "2026-03-01" })).toEqual([]);
  });

  it("uses the date in the rule's zone, not in UTC", () => {
    // 23:00Z on Monday is already Tuesday in Kolkata.
    const rule = { ...weekly, timeZone: "Asia/Kolkata", weekdays: weekdayBit(2) };
    expect(dates(rule, new Date("2026-03-02T23:00:00Z"))[0]).toBe("2026-03-03");
  });
});
