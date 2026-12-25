import { describe, expect, it } from "vitest";

import { safeCallbackPath } from "./redirects";
import { signInErrorMessage } from "./signin-errors";

describe("safeCallbackPath", () => {
  it.each(["/trainer", "/client?day=1"])("keeps %s", (path) => {
    expect(safeCallbackPath(path)).toBe(path);
  });

  it.each([undefined, "", "https://evil.test", "//evil.test", "/\\evil.test", "trainer"])(
    "replaces %s",
    (path) => {
      expect(safeCallbackPath(path)).toBe("/dashboard");
    },
  );
});

describe("signInErrorMessage", () => {
  it("explains known codes and never echoes unknown ones", () => {
    expect(signInErrorMessage(undefined)).toBeNull();
    expect(signInErrorMessage("Verification")).toMatch(/expired/);
    expect(signInErrorMessage("constructor")).toBe("Sign-in failed. Please try again.");
  });
});
