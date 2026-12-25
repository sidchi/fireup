import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  databaseProvider,
  DEFAULT_DATABASE_URL,
  resolveDatabaseUrl,
  toPostgresSchema,
  UnsupportedDatabaseUrlError,
} from "./db-provider";

describe("databaseProvider", () => {
  it("picks the provider from the scheme", () => {
    expect(databaseProvider("file:./dev.db")).toBe("sqlite");
    expect(databaseProvider("postgres://localhost/x")).toBe("postgresql");
    expect(databaseProvider("postgresql://localhost/x")).toBe("postgresql");
  });

  it("never echoes a rejected URL, which may hold a password", () => {
    expect(() => databaseProvider("mysql://u:hunter2@host/db")).toThrow(
      UnsupportedDatabaseUrlError,
    );
    expect(() => databaseProvider("mysql://u:hunter2@host/db")).not.toThrow(/hunter2/);
  });
});

describe("resolveDatabaseUrl", () => {
  it("falls back to SQLite locally but not on Vercel", () => {
    expect(resolveDatabaseUrl({})).toBe(DEFAULT_DATABASE_URL);
    expect(resolveDatabaseUrl({ DATABASE_URL: "file:./x.db" })).toBe("file:./x.db");
    expect(() => resolveDatabaseUrl({ VERCEL: "1" })).toThrow(/DATABASE_URL/);
  });
});

describe("toPostgresSchema", () => {
  const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

  it("matches the committed Postgres schema", () => {
    expect(toPostgresSchema(read("prisma/schema.prisma"))).toBe(
      read("prisma/postgres/schema.prisma"),
    );
  });

  it("fails loudly if the source changes shape", () => {
    expect(() => toPostgresSchema("datasource db {}")).toThrow(/provider/);
  });
});
