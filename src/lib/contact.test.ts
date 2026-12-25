import { describe, expect, it } from "vitest";

import { parseEmail, parsePhone } from "./contact";

describe("parseEmail", () => {
  it("lower-cases a plausible address", () => {
    expect(parseEmail("  Asha.Client@Example.COM ")).toBe("asha.client@example.com");
  });

  it.each(["", "asha", "asha@example", "a b@example.com", "a@example.com, b@example.com"])(
    "rejects %o",
    (value) => expect(parseEmail(value)).toBeNull(),
  );
});

describe("parsePhone", () => {
  it("strips punctuation to E.164", () => {
    expect(parsePhone("+1 (202) 555-0143")).toBe("+12025550143");
  });

  it.each(["", "2025550143", "+0123456789", "+12345", "+1202555014312345", "+1 202 CALL"])(
    "rejects %o",
    (value) => expect(parsePhone(value)).toBeNull(),
  );
});
