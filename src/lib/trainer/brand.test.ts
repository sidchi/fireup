import { describe, expect, it } from "vitest";

import { app } from "@/lib/app";

import { contrastWithWhite, isHexColor, MIN_CONTRAST } from "./brand";

describe("brand colour", () => {
  it("measures WCAG contrast against white", () => {
    expect(contrastWithWhite("#000000")).toBeCloseTo(21);
    expect(contrastWithWhite("#ffffff")).toBeCloseTo(1);
    // The familiar boundary grey: #767676 passes AA and #777777 just fails.
    expect(contrastWithWhite("#767676")).toBeGreaterThanOrEqual(MIN_CONTRAST);
    expect(contrastWithWhite("#777777")).toBeLessThan(MIN_CONTRAST);
  });

  it("has a readable default", () => {
    expect(contrastWithWhite(app.themeColor)).toBeGreaterThanOrEqual(MIN_CONTRAST);
  });

  it("accepts only six-digit hex, so nothing else can reach a style attribute", () => {
    expect(isHexColor("#C2410C")).toBe(true);
    for (const value of ["red", "#fff", "#12345g", "#000000;x", "url(x)"]) {
      expect(isHexColor(value)).toBe(false);
    }
  });
});
