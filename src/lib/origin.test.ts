import { describe, expect, it } from "vitest";

import { appOrigin } from "./origin";

describe("appOrigin", () => {
  it("prefers the sign-in origin and drops any path", () => {
    expect(
      appOrigin({ NEXTAUTH_URL: "https://a.test/x", NEXT_PUBLIC_APP_URL: "https://b.test" }),
    ).toBe("https://a.test");
  });

  it("falls back to the app URL, then localhost", () => {
    expect(appOrigin({ NEXT_PUBLIC_APP_URL: "https://b.test/" })).toBe("https://b.test");
    expect(appOrigin({})).toBe("http://localhost:3000");
  });
});
