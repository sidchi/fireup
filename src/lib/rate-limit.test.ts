import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDatabase, type TestDatabase } from "@/test/db";

import { consumeRateLimit } from "./rate-limit";

const rule = { scope: "test", limit: 3, windowMs: 60_000 };
const at = (iso: string) => new Date(iso);

describe("consumeRateLimit", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  it("allows exactly the limit when requests arrive at once", async () => {
    const now = at("2026-03-01T10:00:00Z");
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        consumeRateLimit(db.prisma, { ...rule, subject: "burst" }, now),
      ),
    );
    expect(results.filter(Boolean)).toHaveLength(3);
  });

  it("starts again in the next window, and counts subjects and scopes apart", async () => {
    const spend = (subject: string, when: string, scope = "test") =>
      consumeRateLimit(db.prisma, { ...rule, scope, subject, limit: 1 }, at(when));

    expect(await spend("a", "2026-03-01T11:00:00Z")).toBe(true);
    expect(await spend("a", "2026-03-01T11:00:59Z")).toBe(false);
    expect(await spend("b", "2026-03-01T11:00:00Z")).toBe(true);
    expect(await spend("a", "2026-03-01T11:00:00Z", "other")).toBe(true);
    expect(await spend("a", "2026-03-01T11:01:00Z")).toBe(true);
  });

  it("stores no addresses and drops windows older than a day", async () => {
    const subject = "asha.demo@example.com";
    await consumeRateLimit(db.prisma, { ...rule, subject }, at("2026-03-01T12:00:00Z"));
    await consumeRateLimit(db.prisma, { ...rule, subject }, at("2026-03-05T12:00:00Z"));

    const rows = await db.prisma.rateLimitWindow.findMany();
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain("example.com");
  });
});
