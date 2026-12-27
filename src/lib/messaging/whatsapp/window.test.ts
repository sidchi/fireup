import { describe, expect, it } from "vitest";

import { isWindowOpen, WINDOW_MARGIN_MS, WINDOW_MS } from "./window";

const now = new Date("2026-03-01T06:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);

describe("the 24-hour window", () => {
  it.each([
    ["is closed for someone who never wrote", null, false],
    ["opens when they write", ago(0), true],
    ["stays open for most of a day", ago(WINDOW_MS - WINDOW_MARGIN_MS - 1), true],
    ["closes a little early", ago(WINDOW_MS - WINDOW_MARGIN_MS), false],
    ["is closed after a day", ago(WINDOW_MS), false],
  ])("%s", (_, lastInboundAt, open) => {
    expect(isWindowOpen(lastInboundAt, now)).toBe(open);
  });
});
