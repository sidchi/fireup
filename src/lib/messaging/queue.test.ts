import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { recordConsent } from "@/lib/consent";
import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createConsentedPair } from "@/test/factories";

import { DEFAULT_TTL_MS, enqueueMessage, requeueMessage } from "./queue";

const NOW = new Date("2026-03-01T06:00:00Z");

describe("the message queue", () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  const setUp = async () => {
    const pair = await createConsentedPair(db.prisma);
    const input = {
      clientProfileId: pair.client.id,
      channelId: pair.channel.id,
      idempotencyKey: `key-${pair.client.id}`,
      subject: "Today",
      body: "Plan",
    };
    const enqueue = (overrides = {}) =>
      enqueueMessage(db.prisma, pair.trainer.id, { ...input, ...overrides }, NOW);
    return { ...pair, input, enqueue };
  };

  const sessionFor = async (clientProfileId: string) => {
    const plan = await db.prisma.plan.create({
      data: { clientProfileId, title: "Plan", sessions: { create: { title: "Legs" } } },
      include: { sessions: true },
    });
    return plan.sessions[0]!.id;
  };

  it("queues a message, due now, with a limited life", async () => {
    const { enqueue, client } = await setUp();
    const sessionId = await sessionFor(client.id);

    expect(await enqueue({ sessionId })).toMatchObject({
      outcome: "queued",
      message: {
        status: "QUEUED",
        sessionId,
        nextAttemptAt: NOW,
        expiresAt: new Date(NOW.getTime() + DEFAULT_TTL_MS),
      },
    });
  });

  it("returns the first message when the same request is repeated", async () => {
    const { enqueue } = await setUp();

    const results = await Promise.all([enqueue(), enqueue(), enqueue()]);

    expect(results.map((r) => r.outcome).sort()).toEqual(["duplicate", "duplicate", "queued"]);
    expect(new Set(results.map((r) => "message" in r && r.message.id)).size).toBe(1);
  });

  it("refuses to reuse a key for different content", async () => {
    const { enqueue } = await setUp();
    await enqueue();

    expect(await enqueue({ body: "Another plan" })).toEqual({ outcome: "key-conflict" });
  });

  it("does not let another trainer queue for, or probe, a client", async () => {
    const { input, enqueue } = await setUp();
    await enqueue();
    const other = await createConsentedPair(db.prisma);

    expect(await enqueueMessage(db.prisma, other.trainer.id, input)).toEqual({
      outcome: "not-found",
    });
  });

  it("rejects someone else's channel or session", async () => {
    const { enqueue } = await setUp();
    const other = await createConsentedPair(db.prisma);
    const sessionId = await sessionFor(other.client.id);

    expect(await enqueue({ channelId: other.channel.id })).toEqual({ outcome: "not-found" });
    expect(await enqueue({ sessionId })).toEqual({ outcome: "not-found" });
  });

  it("queues nothing without consent", async () => {
    const { client, channel, enqueue } = await setUp();
    await recordConsent(db.prisma, {
      clientProfileId: client.id,
      channelId: channel.id,
      action: "REVOKED",
      source: "SETTINGS",
      policyVersion: "test-1",
    });

    expect(await enqueue()).toEqual({ outcome: "blocked", reason: "NO_CONSENT" });
    expect(await db.prisma.message.count({ where: { clientProfileId: client.id } })).toBe(0);
  });

  it("requeues only its own trainer's dead letters", async () => {
    const { enqueue, trainer } = await setUp();
    const result = await enqueue();
    const id = "message" in result ? result.message.id : "";
    expect(await requeueMessage(db.prisma, trainer.id, id)).toBe(false);
    await db.prisma.message.update({
      where: { id },
      data: { status: "DEAD", attempts: 5, lastError: "expired" },
    });

    const other = await createConsentedPair(db.prisma);
    expect(await requeueMessage(db.prisma, other.trainer.id, id)).toBe(false);
    expect(await requeueMessage(db.prisma, trainer.id, id, NOW)).toBe(true);
    expect(await db.prisma.message.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: "QUEUED",
      attempts: 0,
      lastError: null,
      nextAttemptAt: NOW,
    });
  });
});
