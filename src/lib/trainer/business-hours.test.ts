import { describe, expect, it } from "vitest";

import { describeHours, formatTime, hoursFieldName, parseDay, parseTime } from "./business-hours";

/** Parses Monday from [start, end] pairs, one per slot. */
function monday(...pairs: [string, string][]) {
  const values = new Map<string, string>();
  pairs.forEach(([start, end], slot) => {
    values.set(hoursFieldName(1, slot, "start"), start);
    values.set(hoursFieldName(1, slot, "end"), end);
  });
  return parseDay(1, (name) => values.get(name) ?? "");
}

const interval = (startMinute: number, endMinute: number) => ({
  weekday: 1,
  startMinute,
  endMinute,
});

describe("times", () => {
  it("round-trips minutes after midnight", () => {
    expect(parseTime("07:30")).toBe(450);
    expect(formatTime(450)).toBe("07:30");
    expect(formatTime(1440)).toBe("00:00");
  });

  it.each(["", "24:00", "7:30", "07:60", "noon"])("rejects %j", (value) => {
    expect(parseTime(value)).toBeNull();
  });
});

describe("parseDay", () => {
  it("treats blank fields as closed", () => {
    expect(monday(["", ""], ["", ""])).toEqual({ intervals: [] });
  });

  it("returns a split day in time order, allowing back-to-back intervals", () => {
    expect(monday(["17:00", "20:00"], ["07:00", "17:00"])).toEqual({
      intervals: [interval(420, 1020), interval(1020, 1200)],
    });
  });

  it("reads a closing time of 00:00 as the end of the day", () => {
    expect(monday(["18:00", "00:00"])).toEqual({ intervals: [interval(1080, 1440)] });
  });

  it.each<[string, [string, string][], RegExp]>([
    ["a missing end", [["09:00", ""]], /both/],
    ["an end before the start", [["17:00", "09:00"]], /after/],
    ["an empty interval", [["09:00", "09:00"]], /after/],
    [
      "overlapping intervals",
      [
        ["09:00", "12:00"],
        ["11:00", "13:00"],
      ],
      /overlap/,
    ],
  ])("rejects %s", (_label, pairs, message) => {
    expect(monday(...pairs)).toEqual({ error: expect.stringMatching(message) });
  });
});

describe("describeHours", () => {
  it("lists all seven days, marking the closed ones", () => {
    const lines = describeHours([interval(1020, 1200), interval(420, 660)]);
    expect(lines).toHaveLength(7);
    expect(lines[0]).toEqual({ day: "Monday", text: "07:00–11:00, 17:00–20:00" });
    expect(lines[6]).toEqual({ day: "Sunday", text: "Closed" });
  });
});
