import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";

import { readMigrations } from "@/test/db";

describe("the scheduling migration", () => {
  it("carries existing session times over without losing what hangs off them", () => {
    const migrations = readMigrations("sqlite");
    const index = migrations.findIndex((sql) => sql.includes('CREATE TABLE "Occurrence"'));
    const db = new Database(":memory:");
    for (const sql of migrations.slice(0, index)) db.exec(sql);
    // Only the rows under test; their parents do not matter here.
    db.pragma("foreign_keys = OFF");
    db.exec(`
      INSERT INTO "Session" (id, planId, title, startsAt, status, updatedAt) VALUES
        ('timed', 'p', 'A', '2026-03-01T06:00:00.000+00:00', 'SKIPPED', '2026-01-01'),
        ('draft', 'p', 'B', NULL, 'SCHEDULED', '2026-01-01');
      INSERT INTO "SessionItem" (id, sessionId, position, kind, title)
        VALUES ('i', 'timed', 0, 'NOTE', 'Warm up');
    `);
    db.pragma("foreign_keys = ON");
    db.exec(migrations[index]!);

    expect(db.prepare('SELECT sessionId, slotDate, status FROM "Occurrence"').all()).toEqual([
      { sessionId: "timed", slotDate: "2026-03-01", status: "SKIPPED" },
    ]);
    expect(db.prepare('SELECT count(*) AS n FROM "Session"').get()).toEqual({ n: 2 });
    expect(db.prepare('SELECT count(*) AS n FROM "SessionItem"').get()).toEqual({ n: 1 });
    db.close();
  });
});
