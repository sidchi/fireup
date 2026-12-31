import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { markRead } from "@/lib/inbox/conversations";
import { exportAccount } from "@/lib/privacy/export";
import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createPair } from "@/test/factories";
import { createMemorySender, fakeSubscription } from "@/test/push";

import { removeDevice, saveDevice } from "./devices";
import { handleSubscribe, handleUnsubscribe } from "./http";
import { pushDuePlans, pushTrainers } from "./notify";
import { MAX_DEVICES, REPUSH_MS, SUBSCRIBE_LIMIT } from "./policy";
import { pushToUser } from "./send";

const NOW = new Date("2026-03-02T06:00:00Z");
const later = (ms: number) => new Date(NOW.getTime() + ms);
const note = { title: "fireup", body: "Hi", url: "/client", tag: "plan" };

describe("web push", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());
  // Due plans are looked for across all accounts.
  beforeEach(async () => {
    await db.prisma.pushSubscription.deleteMany();
  });

  async function subscribed(userId: string) {
    const device = fakeSubscription();
    await saveDevice(db.prisma, userId, device, NOW);
    return device;
  }
  const endpoints = async (userId: string) =>
    (await db.prisma.pushSubscription.findMany({ where: { userId } })).map((d) => d.endpoint);
  const suspend = (userId: string) =>
    db.prisma.user.update({ where: { id: userId }, data: { suspendedAt: NOW } });

  describe("devices", () => {
    it("moves a device to whoever saved it last", async () => {
      const first = await createPair(db.prisma);
      const second = await createPair(db.prisma);
      const device = await subscribed(first.user.id);

      await saveDevice(db.prisma, second.user.id, device, later(1));

      expect(await endpoints(first.user.id)).toEqual([]);
      expect(await endpoints(second.user.id)).toEqual([device.endpoint]);
    });

    it("keeps only the most recently seen", async () => {
      const { user } = await createPair(db.prisma);
      const devices = Array.from({ length: MAX_DEVICES + 1 }, fakeSubscription);

      for (const [i, device] of devices.entries()) {
        await saveDevice(db.prisma, user.id, device, later(i));
      }

      const kept = await endpoints(user.id);
      expect(kept).toHaveLength(MAX_DEVICES);
      expect(kept).not.toContain(devices[0]!.endpoint);
    });

    it("lets nobody remove someone else's device", async () => {
      const owner = await createPair(db.prisma);
      const other = await createPair(db.prisma);
      const device = await subscribed(owner.user.id);

      await removeDevice(db.prisma, other.user.id, device.endpoint);

      expect(await endpoints(owner.user.id)).toEqual([device.endpoint]);
    });

    it("saves and removes over HTTP, refusing what is not a subscription", async () => {
      const { user } = await createPair(db.prisma);
      const { endpoint, p256dh, auth } = fakeSubscription();
      const post = (body: string) =>
        new Request("https://fireup.test/api/push/subscriptions", { method: "POST", body });

      const good = JSON.stringify({ endpoint, keys: { p256dh, auth } });
      expect((await handleSubscribe(db.prisma, user.id, post(good), NOW)).status).toBe(204);
      expect((await handleSubscribe(db.prisma, user.id, post("{"), NOW)).status).toBe(400);
      expect((await handleUnsubscribe(db.prisma, user.id, post("{}"))).status).toBe(400);
      const gone = post(JSON.stringify({ endpoint }));
      expect((await handleUnsubscribe(db.prisma, user.id, gone)).status).toBe(204);
      expect(await endpoints(user.id)).toEqual([]);
    });

    it("limits how often an account may save", async () => {
      const { user } = await createPair(db.prisma);
      const save = () =>
        handleSubscribe(
          db.prisma,
          user.id,
          new Request("https://fireup.test", { method: "POST", body: "{}" }),
          NOW,
        );
      for (let i = 0; i < SUBSCRIBE_LIMIT.limit; i += 1) await save();

      expect((await save()).status).toBe(429);
    });

    it("exports devices without anything that could be used to push to them", async () => {
      const { user } = await createPair(db.prisma);
      const device = await subscribed(user.id);

      const data = await exportAccount(db.prisma, user.id, NOW);

      expect(data?.notificationDevices).toEqual([
        { pushService: "fcm.googleapis.com", addedAt: NOW },
      ]);
      const text = JSON.stringify(data);
      expect(text).not.toContain(device.endpoint);
      expect(text).not.toContain(device.auth);
    });

    it("forgets devices with the account", async () => {
      const { user } = await createPair(db.prisma);
      await subscribed(user.id);

      await db.prisma.user.delete({ where: { id: user.id } });

      expect(await db.prisma.pushSubscription.count()).toBe(0);
    });
  });

  describe("pushToUser", () => {
    it("drops devices that are gone and survives ones that fail", async () => {
      const { user } = await createPair(db.prisma);
      const [fine, gone, broken] = [
        await subscribed(user.id),
        await subscribed(user.id),
        await subscribed(user.id),
      ];
      const log = vi.spyOn(console, "error").mockImplementation(() => {});

      const sent = await pushToUser(
        db.prisma,
        {
          async send({ endpoint }) {
            if (endpoint === broken.endpoint) throw new Error(`refused ${endpoint}`);
            return endpoint === gone.endpoint ? "gone" : "sent";
          },
        },
        user.id,
        note,
      );

      expect(sent).toBe(1);
      expect((await endpoints(user.id)).sort()).toEqual([fine.endpoint, broken.endpoint].sort());
      expect(log.mock.calls.join()).not.toContain("fcm");
    });

    it("sends nothing to a suspended account", async () => {
      const { user } = await createPair(db.prisma);
      await subscribed(user.id);
      await suspend(user.id);
      const { sender, sent } = createMemorySender();

      expect(await pushToUser(db.prisma, sender, user.id, note)).toBe(0);
      expect(sent).toEqual([]);
    });
  });

  describe("telling a trainer", () => {
    async function setUp() {
      const pair = await createPair(db.prisma);
      const device = await subscribed(pair.trainer.userId);
      const write = () =>
        db.prisma.reply.create({
          data: {
            clientProfileId: pair.client.id,
            userId: pair.user.id,
            providerMessageId: randomUUID(),
            body: "My knee hurts",
          },
        });
      const memory = createMemorySender();
      const push = (now = NOW) => pushTrainers(db.prisma, memory.sender, [pair.client.id], now);
      return { ...pair, ...memory, device, write, push };
    }

    it("sends a link, naming nobody and quoting nothing", async () => {
      const t = await setUp();
      await t.write();

      expect(await t.push()).toBe(1);

      expect(t.sent[0]!.endpoint).toBe(t.device.endpoint);
      expect(t.sent[0]!.notification.url).toBe(`/trainer/inbox/${t.client.id}`);
      const shown = `${t.sent[0]!.notification.title} ${t.sent[0]!.notification.body}`;
      expect(shown).not.toMatch(/knee|Client\b/);
    });

    it("sends once for a burst, and again after a while or once read", async () => {
      const t = await setUp();
      const first = await t.write();

      await Promise.all([t.push(), t.push()]);
      await t.push(later(REPUSH_MS - 1));
      expect(t.sent).toHaveLength(1);
      await t.push(later(REPUSH_MS));
      expect(t.sent).toHaveLength(2);

      await markRead(db.prisma, t.trainer.id, t.client.id, [first.id], NOW);
      await t.write();
      await t.push(later(REPUSH_MS + 1));
      expect(t.sent).toHaveLength(3);
    });

    it("ignores the email setting, which is a separate choice", async () => {
      const t = await setUp();
      await t.write();
      await db.prisma.trainerProfile.update({
        where: { id: t.trainer.id },
        data: { replyEmails: false },
      });

      expect(await t.push()).toBe(1);
    });

    it("sends nothing when there is nothing unread", async () => {
      const t = await setUp();

      expect(await t.push()).toBe(0);
    });
  });

  describe("telling a client their plan is due", () => {
    async function setUp({ startsAt = NOW } = {}) {
      const pair = await createPair(db.prisma);
      const plan = await db.prisma.plan.create({
        data: { clientProfileId: pair.client.id, title: "Week 1" },
      });
      const session = await db.prisma.session.create({
        data: {
          planId: plan.id,
          title: "Rehab for knee",
          occurrences: { create: { slotDate: "2026-03-02", startsAt } },
        },
      });
      await subscribed(pair.user.id);
      return { ...pair, session };
    }
    const run = (sender = createMemorySender().sender, deadline = later(1000)) =>
      pushDuePlans(db.prisma, sender, {
        since: later(-60_000),
        now: () => NOW,
        deadline,
      });

    it("says so once, without saying what the plan is", async () => {
      await setUp();
      const { sender, sent } = createMemorySender();

      await Promise.all([run(sender), run(sender)]);
      await run(sender);

      expect(sent).toHaveLength(1);
      expect(JSON.stringify(sent[0]!.notification)).not.toContain("knee");
    });

    it.each([
      ["not due yet", later(1)],
      ["too long past", later(-60_000)],
    ])("leaves a date that is %s", async (_label, startsAt) => {
      await setUp({ startsAt });

      expect(await run()).toBe(0);
    });

    it("leaves skipped dates and suspended accounts alone", async () => {
      const skipped = await setUp();
      await db.prisma.occurrence.updateMany({
        where: { sessionId: skipped.session.id },
        data: { status: "SKIPPED" },
      });
      await suspend((await setUp()).user.id);
      await suspend((await setUp()).trainer.userId);

      expect(await run()).toBe(0);
    });

    it("leaves the date for the next run when out of time", async () => {
      await setUp();

      expect(await run(undefined, NOW)).toBe(0);
      expect(await run()).toBe(1);
    });
  });
});
