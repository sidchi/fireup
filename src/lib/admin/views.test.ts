import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { optOutChannel } from "@/lib/consent";
import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createConsentedPair } from "@/test/factories";

import { countAccounts, countMessages, listProblems, listTrainerSignals } from "./monitoring";
import { pageNumber } from "./paging";
import { findUserDetail, listUsers, USERS_PAGE_SIZE } from "./users";

const NOW = new Date("2026-03-20T09:00:00Z");
/** Stands for anything about a client's health or how to reach them. */
const SECRET = "PRIVATE-MARKER";

let db: TestDatabase;
let insensitive: boolean;

beforeAll(async () => {
  db = await createTestDatabase();
  insensitive = db.provider === "postgresql";
});
afterAll(() => db.dispose());
beforeEach(async () => {
  await db.prisma.user.deleteMany();
});

/** A client with health data everywhere it can be, and one dead message. */
async function seeded() {
  const pair = await createConsentedPair(db.prisma);
  const ids = { clientProfileId: pair.client.id, userId: pair.user.id };
  await db.prisma.clientProfile.update({
    where: { id: pair.client.id },
    data: { notes: SECRET },
  });
  const plan = await db.prisma.plan.create({
    data: { clientProfileId: pair.client.id, title: SECRET },
  });
  await db.prisma.session.create({ data: { planId: plan.id, title: SECRET } });
  await db.prisma.reply.create({
    data: { ...ids, providerMessageId: `reply-${pair.client.id}`, body: SECRET },
  });
  const message = await db.prisma.message.create({
    data: {
      ...ids,
      channelId: pair.channel.id,
      idempotencyKey: `key-${pair.client.id}`,
      subject: SECRET,
      body: SECRET,
      status: "DEAD",
      lastError: "attempts-exhausted",
      createdAt: NOW,
    },
  });
  return { ...pair, message };
}

describe("what an admin is shown", () => {
  it("holds no client content or addresses in monitoring", async () => {
    const { channel, message, trainer } = await seeded();
    const views = [
      await countAccounts(db.prisma),
      await countMessages(db.prisma, NOW),
      await listProblems(db.prisma, NOW),
      await listTrainerSignals(db.prisma, NOW),
    ];
    const shown = JSON.stringify(views);
    expect(shown).not.toContain(SECRET);
    expect(shown).not.toContain(channel.address);

    expect(views[0]).toEqual({ trainers: 1, clients: 1, admins: 0, suspended: 0 });
    expect(views[1]).toEqual({ DEAD: 1 });
    expect(views[2]).toMatchObject([
      {
        id: message.id,
        channel: "EMAIL",
        lastError: "attempts-exhausted",
        retryable: true,
        trainer: { userId: trainer.userId },
      },
    ]);
  });

  it("holds no client content in an account's details", async () => {
    const { user, trainer } = await seeded();
    const client = await findUserDetail(db.prisma, user.id, NOW);
    const own = await findUserDetail(db.prisma, trainer.userId, NOW);

    expect(JSON.stringify([client, own])).not.toContain(SECRET);
    expect(client).toMatchObject({ trainer: null, trainersCount: 1, canBecomeAdmin: false });
    expect(own).toMatchObject({
      trainer: { clients: 1, quota: 500, used: 0, tier: "FREE" },
      canBecomeAdmin: false,
    });
    expect(await findUserDetail(db.prisma, "nobody")).toBeNull();
  });
});

describe("delivery problems", () => {
  it("drops those older than a week and stops offering a retry after 12 hours", async () => {
    await seeded();
    const later = (hours: number) => new Date(NOW.getTime() + hours * 60 * 60 * 1000);
    expect(await listProblems(db.prisma, later(13))).toMatchObject([{ retryable: false }]);
    expect(await listProblems(db.prisma, later(8 * 24))).toEqual([]);
  });
});

describe("trainers to watch", () => {
  it("puts complaints before opt-outs before volume, counting each client once", async () => {
    const complained = await createConsentedPair(db.prisma);
    const left = await createConsentedPair(db.prisma);
    const busy = await createConsentedPair(db.prisma);
    await createConsentedPair(db.prisma); // Quiet: not listed.
    await optOutChannel(db.prisma, complained.channel.id, "SPAM_COMPLAINT", NOW);
    await optOutChannel(db.prisma, left.channel.id, "UNSUBSCRIBE_LINK", NOW);
    await db.prisma.consentEvent.create({
      data: {
        userId: left.user.id,
        clientProfileId: left.client.id,
        channelId: left.channel.id,
        action: "REVOKED",
        source: "INBOUND_KEYWORD",
        policyVersion: "test-1",
        createdAt: NOW,
      },
    });
    await db.prisma.messageUsage.create({
      data: { trainerId: busy.trainer.id, period: "2026-03", used: 400 },
    });

    expect(await listTrainerSignals(db.prisma, NOW)).toMatchObject([
      { userId: complained.trainer.userId, complaints: 1, optOuts: 0 },
      { userId: left.trainer.userId, complaints: 0, optOuts: 1 },
      { userId: busy.trainer.userId, used: 400, quota: 500, suspended: false },
    ]);
  });
});

describe("finding accounts", () => {
  it("searches names, addresses and business names, whatever the case", async () => {
    const { trainer, user } = await createConsentedPair(db.prisma);
    const find = async (query: string, role?: "CLIENT" | "TRAINER") =>
      (await listUsers(db.prisma, { query, role }, insensitive)).users.map((u) => u.id);

    expect(await find(trainer.businessName.toUpperCase())).toEqual([trainer.userId]);
    expect(await find(user.email!.toUpperCase())).toEqual([user.id]);
    expect(await find("", "CLIENT")).toEqual([user.id]);
    expect(await find("  ")).toHaveLength(2);
    expect(await find("no such person")).toEqual([]);
  });

  it("pages through them", async () => {
    await db.prisma.user.createMany({
      data: Array.from({ length: USERS_PAGE_SIZE + 1 }, (_, i) => ({
        name: `User ${i}`,
        role: "TRAINER" as const,
      })),
    });
    const first = await listUsers(db.prisma, {});
    const second = await listUsers(db.prisma, { page: 2 });
    expect([first.users.length, first.hasMore]).toEqual([USERS_PAGE_SIZE, true]);
    expect([second.users.length, second.hasMore]).toEqual([1, false]);
  });

  it.each([
    ["3", 3],
    ["0", 1],
    ["-1", 1],
    ["2.5", 1],
    [undefined, 1],
    [["2", "3"], 1],
  ])("reads page %o as %i", (value, expected) => {
    expect(pageNumber(value)).toBe(expected);
  });
});
