import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { sendBlockReason } from "@/lib/consent";
import { createTestDatabase, type TestDatabase } from "@/test/db";

import { SEED_CLIENTS, SEED_TRAINERS } from "./data";
import { assertSeedAllowed, seed } from "./seed";

const NOW = new Date("2026-05-01T12:00:00Z");

describe("seed", () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  async function counts() {
    return {
      users: await db.prisma.user.count(),
      hours: await db.prisma.businessHours.count(),
      channels: await db.prisma.channel.count(),
      clients: await db.prisma.clientProfile.count(),
      consent: await db.prisma.consentEvent.count(),
      sessions: await db.prisma.session.count(),
      items: await db.prisma.sessionItem.count(),
      templateItems: await db.prisma.templateItem.count(),
    };
  }

  it("is idempotent and leaves every seeded client contactable", async () => {
    await seed(db.prisma, NOW);
    const first = await counts();
    await seed(db.prisma, NOW);
    expect(await counts()).toEqual(first);
    expect(first).toEqual({
      users: 5,
      hours: 10,
      channels: 6,
      clients: 4,
      consent: 8,
      sessions: 4,
      items: 8,
      templateItems: 2,
    });

    const clients = await db.prisma.clientProfile.findMany({
      include: { user: { include: { channels: true } } },
    });
    for (const client of clients) {
      for (const channel of client.user.channels) {
        const target = { clientProfileId: client.id, channelId: channel.id };
        expect(await sendBlockReason(db.prisma, target)).toBeNull();
      }
    }
  });

  it("uses only reserved email domains and fictional phone ranges", () => {
    for (const person of [...SEED_CLIENTS, ...SEED_TRAINERS]) {
      expect(person.email).toMatch(/@example\.com$/);
    }
    for (const client of SEED_CLIENTS) {
      expect(client.phone).toMatch(/^(\+120255501\d\d|\+447700900\d{3})$/);
    }
  });

  it("refuses to run in production", () => {
    expect(() => assertSeedAllowed({ NODE_ENV: "production" })).toThrow(/production/);
    expect(() => assertSeedAllowed({ VERCEL_ENV: "production" })).toThrow(/production/);
    expect(() => assertSeedAllowed({ NODE_ENV: "development" })).not.toThrow();
  });
});
