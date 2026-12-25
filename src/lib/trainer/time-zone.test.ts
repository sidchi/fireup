import { describe, expect, it } from "vitest";

import { isTimeZone, modernTimeZone, timeZoneOptions } from "./time-zone";

describe("time zones", () => {
  it.each(["UTC", "Asia/Kolkata", "Asia/Calcutta", "America/Argentina/Buenos_Aires"])(
    "accepts %s",
    (name) => expect(isTimeZone(name)).toBe(true),
  );

  it.each(["", "+05:30", "IST", "Mars/Olympus_Mons", "Asia/Kolkata; DROP TABLE"])(
    "refuses %j",
    (name) => expect(isTimeZone(name)).toBe(false),
  );

  it("offers current names, each valid and listed once", () => {
    const options = timeZoneOptions("Asia/Calcutta");
    expect(options).toContain("Asia/Kolkata");
    expect(options).toContain("UTC");
    // A value already stored is kept, so saving an unrelated change cannot silently alter it.
    expect(options).toContain("Asia/Calcutta");
    expect(timeZoneOptions()).not.toContain("Asia/Calcutta");
    expect(new Set(options).size).toBe(options.length);
    expect(options.filter((name) => !isTimeZone(name))).toEqual([]);
    expect(modernTimeZone("Europe/Kiev")).toBe("Europe/Kyiv");
  });
});
