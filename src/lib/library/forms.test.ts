import { describe, expect, it } from "vitest";

import { describeExercise, describeFood } from "./describe";
import { parseExercise, parseFood, parseTemplate, parseTemplateItem } from "./forms";

describe("parseExercise", () => {
  it("cleans a full entry and keeps only the video id", () => {
    expect(
      parseExercise({
        name: "  Goblet squat ",
        sets: "3",
        reps: "8-10",
        videoUrl: "https://youtu.be/abcdefghijk?si=tracking",
        notes: "",
      }),
    ).toEqual({
      ok: true,
      value: { name: "Goblet squat", sets: 3, reps: "8-10", notes: null, videoId: "abcdefghijk" },
    });
  });

  it("reports every problem at once", () => {
    const result = parseExercise({
      sets: "2.5",
      reps: "x".repeat(41),
      videoUrl: "https://example.com/watch?v=abcdefghijk",
    });
    expect(result.ok ? [] : Object.keys(result.errors).sort()).toEqual([
      "name",
      "reps",
      "sets",
      "videoUrl",
    ]);
  });
});

describe("parseFood", () => {
  const food = { name: "Poha", serving: "1 bowl" };

  it("accepts decimals and leaves blank macros empty", () => {
    expect(parseFood({ ...food, proteinG: "4.5", calories: "" })).toMatchObject({
      ok: true,
      value: { proteinG: 4.5, calories: null },
    });
  });

  it.each(["-1", "1e3", "0x10", "Infinity", "10001", "12.5"])("refuses %s calories", (calories) => {
    expect(parseFood({ ...food, calories })).toMatchObject({ ok: false });
  });
});

describe("parseTemplate and parseTemplateItem", () => {
  it("needs a name", () => {
    expect(parseTemplate({ name: " " })).toMatchObject({ ok: false });
  });

  it("reads a note or a library entry", () => {
    expect(parseTemplateItem({ note: "Warm up" })).toEqual({
      ok: true,
      value: { kind: "NOTE", note: "Warm up" },
    });
    expect(parseTemplateItem({ entry: "FOOD:abc", details: " 2 bowls " })).toEqual({
      ok: true,
      value: { kind: "FOOD", foodId: "abc", details: "2 bowls" },
    });
    expect(parseTemplateItem({ entry: "EXERCISE:abc" })).toEqual({
      ok: true,
      value: { kind: "EXERCISE", exerciseId: "abc", details: null },
    });
  });

  it.each<Record<string, string>>([
    { entry: "" },
    { entry: "NOTE:abc" },
    { note: "" },
    { entry: "FOOD:a", details: "x".repeat(201) },
  ])("refuses %o", (values) => {
    expect(parseTemplateItem(values)).toMatchObject({ ok: false });
  });
});

describe("summaries", () => {
  it("describes exercises", () => {
    expect(describeExercise({ sets: 3, reps: "10" })).toBe("3 × 10");
    expect(describeExercise({ sets: 1, reps: null })).toBe("1 set");
    expect(describeExercise({ sets: null, reps: "30 s" })).toBe("30 s");
    expect(describeExercise({ sets: null, reps: null })).toBe("");
  });

  it("describes food, keeping zero and skipping unknown macros", () => {
    const food = { serving: "1 cup", calories: 0, proteinG: null, carbsG: 2.5, fatG: null };
    expect(describeFood(food)).toBe("1 cup · 0 kcal · carbs 2.5 g");
  });
});
