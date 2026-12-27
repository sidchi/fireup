import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { findCurrentUser } from "@/lib/auth/access";
import { sendBlockReason } from "@/lib/consent";
import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createConsentedPair } from "@/test/factories";

import { listAudit } from "./audit";
import {
  grantAdmin,
  retryDeadLetter,
  RETRY_WINDOW_MS,
  revokeAdmin,
  setQuota,
  setTier,
  suspendUser,
  unsuspendUser,
} from "./manage";
import { MAX_MONTHLY_QUOTA, parseQuota, TIER_QUOTAS } from "./tiers";

const NOW = new Date("2026-03-02T09:00:00Z");

let db: TestDatabase;
let adminId: string;

beforeAll(async () => {
  db = await createTestDatabase();
});
afterAll(() => db.dispose());
beforeEach(async () => {
  await db.prisma.user.deleteMany();
  await db.prisma.auditEvent.deleteMany();
  adminId = (await db.prisma.user.create({ data: { name: "Admin", role: "ADMIN" } })).id;
});

const audit = async () =>
  (await db.prisma.auditEvent.findMany({ orderBy: { createdAt: "asc" } })).map(
    ({ actorId, action, targetUserId, detail }) => ({ actorId, action, targetUserId, detail }),
  );
const userOf = (id: string) => db.prisma.user.findUniqueOrThrow({ where: { id } });
const profileOf = (id: string) => db.prisma.trainerProfile.findUniqueOrThrow({ where: { id } });

describe("suspension", () => {
  it.each(["client", "trainer"] as const)(
    "of a %s signs them out and blocks messages until lifted",
    async (who) => {
      const pair = await createConsentedPair(db.prisma);
      const userId = who === "client" ? pair.user.id : pair.trainer.userId;
      const target = { clientProfileId: pair.client.id, channelId: pair.channel.id };
      const session = { user: { id: userId } };

      expect(await suspendUser(db.prisma, adminId, userId, "SPAM", NOW)).toBe("done");
      expect(await userOf(userId)).toMatchObject({ suspendedAt: NOW, suspendedReason: "SPAM" });
      expect(await findCurrentUser(db.prisma, session)).toBeNull();
      expect(await sendBlockReason(db.prisma, target)).toBe("SUSPENDED");

      expect(await unsuspendUser(db.prisma, adminId, userId)).toBe("done");
      expect(await findCurrentUser(db.prisma, session)).not.toBeNull();
      expect(await sendBlockReason(db.prisma, target)).toBeNull();

      expect(await audit()).toEqual([
        { actorId: adminId, action: "USER_SUSPENDED", targetUserId: userId, detail: "SPAM" },
        { actorId: adminId, action: "USER_UNSUSPENDED", targetUserId: userId, detail: null },
      ]);
    },
  );

  it("records nothing when there is nothing to change", async () => {
    const { user } = await createConsentedPair(db.prisma);
    await suspendUser(db.prisma, adminId, user.id, "ABUSE", NOW);

    expect(await suspendUser(db.prisma, adminId, user.id, "SPAM")).toBe("unchanged");
    expect((await userOf(user.id)).suspendedReason).toBe("ABUSE");
    expect(await suspendUser(db.prisma, adminId, "nobody", "SPAM")).toBe("not-found");
    expect(await unsuspendUser(db.prisma, adminId, adminId)).toBe("unchanged");
    expect(await audit()).toHaveLength(1);
  });

  it("does not apply to an admin, and only an admin may apply it", async () => {
    const other = await db.prisma.user.create({ data: { name: "Other", role: "ADMIN" } });
    const { trainer, user } = await createConsentedPair(db.prisma);

    expect(await suspendUser(db.prisma, adminId, other.id, "OTHER")).toBe("not-allowed");
    expect(await suspendUser(db.prisma, trainer.userId, user.id, "OTHER")).toBe("not-allowed");
    expect(await audit()).toEqual([]);
  });
});

describe("admin role", () => {
  const account = (data: object = {}) =>
    db.prisma.user.create({
      data: {
        name: "Helper",
        email: "helper@example.com",
        role: "TRAINER",
        emailVerifiedAt: NOW,
        ...data,
      },
    });

  it("is granted to a plain verified account and can be taken away", async () => {
    const { id } = await account();

    expect(await grantAdmin(db.prisma, adminId, id)).toBe("done");
    expect((await userOf(id)).role).toBe("ADMIN");
    expect(await revokeAdmin(db.prisma, adminId, id)).toBe("done");
    expect((await userOf(id)).role).toBe("TRAINER");
    expect(await revokeAdmin(db.prisma, adminId, id)).toBe("unchanged");
    expect((await audit()).map((event) => event.action)).toEqual([
      "ADMIN_GRANTED",
      "ADMIN_REVOKED",
    ]);
  });

  it("is never granted to a trainer, a client or an unproven or suspended account", async () => {
    const { trainer, user } = await createConsentedPair(db.prisma);
    const unproven = await account({ emailVerifiedAt: null });
    const suspended = await account({ email: "s@example.com", suspendedAt: NOW });

    for (const id of [trainer.userId, user.id, unproven.id, suspended.id]) {
      expect(await grantAdmin(db.prisma, adminId, id)).toBe("not-allowed");
    }
    expect(await db.prisma.user.count({ where: { role: "ADMIN" } })).toBe(1);
  });

  it("cannot be taken from yourself, so one admin always remains", async () => {
    expect(await revokeAdmin(db.prisma, adminId, adminId)).toBe("not-allowed");
    expect((await userOf(adminId)).role).toBe("ADMIN");
  });
});

describe("tier and quota", () => {
  it("resets the quota with the tier and lets it be overridden", async () => {
    const { trainer } = await createConsentedPair(db.prisma);
    const { userId } = trainer;

    expect(await setTier(db.prisma, adminId, userId, "PRO", NOW)).toBe("done");
    expect(await profileOf(trainer.id)).toMatchObject({
      subscriptionTier: "PRO",
      monthlyMessageQuota: TIER_QUOTAS.PRO,
    });
    expect(await setQuota(db.prisma, adminId, userId, 42, new Date(NOW.getTime() + 1))).toBe(
      "done",
    );
    // Setting what is already set changes neither the override nor the log.
    expect(await setTier(db.prisma, adminId, userId, "PRO")).toBe("unchanged");
    expect(await setQuota(db.prisma, adminId, userId, 42)).toBe("unchanged");
    expect((await profileOf(trainer.id)).monthlyMessageQuota).toBe(42);
    expect((await audit()).map((event) => event.detail)).toEqual(["FREE -> PRO", "5000 -> 42"]);
  });

  it("applies only to trainers", async () => {
    const { user } = await createConsentedPair(db.prisma);
    expect(await setTier(db.prisma, adminId, user.id, "PRO")).toBe("not-found");
    expect(await setQuota(db.prisma, adminId, user.id, 10)).toBe("not-found");
  });

  it.each([-1, 1.5, MAX_MONTHLY_QUOTA + 1, Number.NaN])("refuses a quota of %s", (quota) => {
    expect(() => setQuota(db.prisma, adminId, "u", quota)).toThrow(RangeError);
  });

  it.each([
    ["0", 0],
    [" 750 ", 750],
    ["100000", 100_000],
    ["100001", null],
    ["-5", null],
    ["1e3", null],
    ["", null],
  ])("parses %o as %s", (input, expected) => {
    expect(parseQuota(input)).toBe(expected);
  });
});

describe("retrying a dead letter", () => {
  async function deadLetter(status: "DEAD" | "FAILED" = "DEAD", createdAt = NOW) {
    const pair = await createConsentedPair(db.prisma);
    const message = await db.prisma.message.create({
      data: {
        clientProfileId: pair.client.id,
        channelId: pair.channel.id,
        userId: pair.user.id,
        idempotencyKey: `key-${pair.client.id}`,
        body: "Plan",
        status,
        attempts: 5,
        lastError: "attempts-exhausted",
        createdAt,
      },
    });
    return { ...pair, message };
  }

  it("queues it again and records which", async () => {
    const { message, trainer } = await deadLetter();

    expect(await retryDeadLetter(db.prisma, adminId, message.id, NOW)).toBe("done");
    expect(await db.prisma.message.findUniqueOrThrow({ where: { id: message.id } })).toMatchObject({
      status: "QUEUED",
      attempts: 0,
      lastError: null,
      nextAttemptAt: NOW,
    });
    expect(await audit()).toEqual([
      {
        actorId: adminId,
        action: "MESSAGE_RETRIED",
        targetUserId: trainer.userId,
        detail: message.id,
      },
    ]);
    expect(await retryDeadLetter(db.prisma, adminId, message.id, NOW)).toBe("unchanged");
  });

  it("refuses an old one, and leaves a refused message alone", async () => {
    const old = await deadLetter("DEAD", new Date(NOW.getTime() - RETRY_WINDOW_MS));
    expect(await retryDeadLetter(db.prisma, adminId, old.message.id, NOW)).toBe("not-allowed");
    const failed = await deadLetter("FAILED");
    expect(await retryDeadLetter(db.prisma, adminId, failed.message.id, NOW)).toBe("unchanged");
    expect(await retryDeadLetter(db.prisma, adminId, "missing", NOW)).toBe("not-found");
    expect(await audit()).toEqual([]);
  });
});

describe("audit log", () => {
  it("lists the newest first with names, and outlives the accounts", async () => {
    const { trainer } = await createConsentedPair(db.prisma);
    await setTier(db.prisma, adminId, trainer.userId, "PRO", NOW);
    await suspendUser(db.prisma, adminId, trainer.userId, "SPAM", new Date(NOW.getTime() + 1));

    const first = await listAudit(db.prisma);
    expect(first.hasMore).toBe(false);
    expect(first.events.map((event) => [event.action, event.actorName])).toEqual([
      ["USER_SUSPENDED", "Admin"],
      ["TIER_CHANGED", "Admin"],
    ]);

    await db.prisma.user.deleteMany();
    const after = await listAudit(db.prisma);
    expect(after.events).toHaveLength(2);
    expect(after.events[0]).toMatchObject({ actorName: null, targetName: null });
  });
});
