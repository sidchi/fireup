import { describe, expect, it } from "vitest";

import { parseSchedule } from "./forms";

const TODAY = "2026-03-02";
const base = { frequency: "WEEKLY", date: "2026-03-04", time: "07:30" };

describe("parseSchedule", () => {
  it("defaults a weekly schedule to the start date's weekday", () => {
    expect(parseSchedule(base, TODAY)).toEqual({
      ok: true,
      value: {
        frequency: "WEEKLY",
        startDate: "2026-03-04",
        minute: 450,
        weekdays: 0b100,
        intervalWeeks: 1,
        untilDate: null,
      },
    });
  });

  it("reads ticked days, the interval and the end date", () => {
    const values = {
      ...base,
      "weekday.1": "on",
      "weekday.7": "on",
      intervalWeeks: "2",
      untilDate: "2026-04-01",
    };
    expect(parseSchedule(values, TODAY)).toMatchObject({
      value: { weekdays: 0b1000001, intervalWeeks: 2, untilDate: "2026-04-01" },
    });
  });

  it("ignores repeat fields for a one-off", () => {
    const values = { ...base, frequency: "ONCE", "weekday.1": "on", untilDate: "nonsense" };
    expect(parseSchedule(values, TODAY)).toMatchObject({
      value: { frequency: "ONCE", weekdays: 0, untilDate: null },
    });
  });

  it.each([
    [{ frequency: "DAILY" }, "frequency"],
    [{ date: "2026-02-30" }, "date"],
    [{ date: "2028-01-01" }, "date"],
    [{ time: "25:00" }, "time"],
    [{ intervalWeeks: "9" }, "intervalWeeks"],
    [{ untilDate: "2026-03-01" }, "untilDate"],
  ])("rejects %o", (change, field) => {
    const result = parseSchedule({ ...base, ...change }, TODAY);
    expect(result.ok ? {} : result.errors).toHaveProperty(field);
  });
});
