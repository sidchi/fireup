import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createPair } from "@/test/factories";

import { recordConsent, sendBlockReason } from "./consent";

const T1 = new Date("2026-02-01T00:00:00Z");
const T2 = new Date("2026-02-02T00:00:00Z");

describe("consent", () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  async function setUp() {
    const pair = await createPair(db.prisma);
    const target = { clientProfileId: pair.client.id, channelId: pair.channel.id };
    const record = (action: "GRANTED" | "REVOKED", at: Date) =>
      recordConsent(db.prisma, {
        ...target,
        action,
        at,
        source: "SETTINGS",
        policyVersion: "test-1",
      });
    return { ...pair, target, record };
  }

  it("blocks until consent is granted", async () => {
    const { target, record } = await setUp();
    expect(await sendBlockReason(db.prisma, target)).toBe("NO_CONSENT");
    await record("GRANTED", T1);
    expect(await sendBlockReason(db.prisma, target)).toBeNull();
  });

  it("lets the latest event win and keeps the history", async () => {
    const { target, record } = await setUp();
    await record("GRANTED", T1);
    await record("REVOKED", T2);
    expect(await sendBlockReason(db.prisma, target)).toBe("NO_CONSENT");
    expect(await db.prisma.consentEvent.count({ where: target })).toBe(2);
  });

  it("treats a revocation as winning a tie", async () => {
    const { target, record } = await setUp();
    await record("REVOKED", T1);
    await record("GRANTED", T1);
    expect(await sendBlockReason(db.prisma, target)).toBe("NO_CONSENT");
  });

  it("blocks an opted-out or unverified channel even with consent", async () => {
    const { target, record, channel } = await setUp();
    await record("GRANTED", T1);
    await db.prisma.channel.update({ where: { id: channel.id }, data: { optedOutAt: T2 } });
    expect(await sendBlockReason(db.prisma, target)).toBe("OPTED_OUT");
    await db.prisma.channel.update({
      where: { id: channel.id },
      data: { optedOutAt: null, verifiedAt: null },
    });
    expect(await sendBlockReason(db.prisma, target)).toBe("UNVERIFIED");
  });

  it("does not carry one trainer's consent over to another", async () => {
    const { user, channel, record } = await setUp();
    await record("GRANTED", T1);
    const other = await createPair(db.prisma);
    const second = await db.prisma.clientProfile.create({
      data: { trainerId: other.trainer.id, userId: user.id },
    });
    expect(
      await sendBlockReason(db.prisma, { clientProfileId: second.id, channelId: channel.id }),
    ).toBe("NO_CONSENT");
  });

  it("refuses to record consent against someone else's channel", async () => {
    const { client } = await setUp();
    const other = await createPair(db.prisma);
    await expect(
      recordConsent(db.prisma, {
        clientProfileId: client.id,
        channelId: other.channel.id,
        action: "GRANTED",
        source: "ADMIN",
        policyVersion: "test-1",
      }),
    ).rejects.toThrow(/foreign key/i);
  });

  it("blocks an unknown channel", async () => {
    const { client } = await setUp();
    expect(
      await sendBlockReason(db.prisma, { clientProfileId: client.id, channelId: "missing" }),
    ).toBe("NO_CONSENT");
  });
});
