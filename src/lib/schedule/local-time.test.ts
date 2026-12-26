import { describe, expect, it } from "vitest";

import { addDays, isLocalDate, mondayOf, toInstant, toLocal, weekday } from "./local-time";

const at = (date: string, time: string, zone: string) => {
  const [hours, minutes] = time.split(":").map(Number);
  return toInstant(date, hours! * 60 + minutes!, zone)
    .toISOString()
    .slice(0, 16);
};

describe("calendar dates", () => {
  it("knows real dates and does arithmetic across months and years", () => {
    expect(isLocalDate("2028-02-29")).toBe(true);
    for (const bad of ["2026-02-29", "2026-13-01", "2026-1-1", "tomorrow", ""]) {
      expect(isLocalDate(bad)).toBe(false);
    }
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(weekday("2026-12-27")).toBe(7);
    expect(mondayOf("2026-12-27")).toBe("2026-12-21");
  });
});

describe("toInstant", () => {
  it.each([
    // The same wall-clock time either side of a change is a different instant.
    ["2026-01-15", "07:00", "Europe/London", "2026-01-15T07:00"],
    ["2026-07-15", "07:00", "Europe/London", "2026-07-15T06:00"],
    ["2026-07-15", "07:00", "Asia/Kolkata", "2026-07-15T01:30"],
    ["2026-07-15", "07:00", "UTC", "2026-07-15T07:00"],
    // New York springs forward at 02:00 on 8 March: 02:30 does not exist and becomes 03:30.
    ["2026-03-08", "01:59", "America/New_York", "2026-03-08T06:59"],
    ["2026-03-08", "02:30", "America/New_York", "2026-03-08T07:30"],
    ["2026-03-08", "03:00", "America/New_York", "2026-03-08T07:00"],
    // It falls back at 02:00 on 1 November: 01:30 happens twice, and means the first.
    ["2026-11-01", "01:30", "America/New_York", "2026-11-01T05:30"],
    // Southern hemisphere, and a half-hour jump.
    ["2026-10-04", "02:30", "Australia/Sydney", "2026-10-03T16:30"],
    ["2026-04-05", "02:30", "Australia/Sydney", "2026-04-04T15:30"],
    ["2026-10-04", "02:15", "Australia/Lord_Howe", "2026-10-03T15:45"],
  ])("%s %s in %s is %sZ", (date, time, zone, expected) => {
    expect(at(date, time, zone)).toBe(expected);
  });

  it("is reversed by toLocal", () => {
    const instant = toInstant("2026-12-25", 23 * 60 + 45, "Pacific/Auckland");
    expect(toLocal(instant, "Pacific/Auckland")).toEqual({ date: "2026-12-25", minute: 1425 });
  });
});
