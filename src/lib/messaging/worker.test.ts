import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createLocalFileStore } from "@/lib/files/local";
import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createConsentedPair } from "@/test/factories";

import { type ChannelProvider, type ChannelProviders, ProviderError } from "./provider";
import { DEFAULT_TTL_MS, enqueueMessage } from "./queue";
import { recordDeliveryReport } from "./status";
import { LEASE_MS, MAX_ATTEMPTS, RETRY_MAX_MS, retryDelayMs, runDueMessages } from "./worker";

const START = new Date("2026-03-01T06:00:00Z");
const nothing = { sent: 0, retried: 0, failed: 0, dead: 0, blocked: 0 };

function fakeProvider(idempotent: boolean) {
  const send = vi.fn<ChannelProvider["send"]>(async (message) => ({
    providerMessageId: `id-${message.idempotencyKey}`,
  }));
  return { idempotent, send };
}

describe("the queue worker", () => {
  let db: TestDatabase;
  let time: number;
  let provider: ReturnType<typeof fakeProvider>;

  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());
  beforeEach(() => {
    time = START.getTime();
    provider = fakeProvider(false);
  });
  // The worker takes any due message, so one test's leftovers would reach the next.
  afterEach(() => db.prisma.message.deleteMany());

  const run = () => {
    const providers: ChannelProviders = { EMAIL: provider, WHATSAPP: provider };
    return runDueMessages(db.prisma, {
      providers,
      unsubscribeUrl: (channelId) => `https://app.example.com/u/${channelId}`,
      files: createLocalFileStore("unused"),
      now: () => new Date(time),
      random: () => 1,
    });
  };

  const queue = async () => {
    const pair = await createConsentedPair(db.prisma);
    const result = await enqueueMessage(
      db.prisma,
      pair.trainer.id,
      {
        clientProfileId: pair.client.id,
        channelId: pair.channel.id,
        idempotencyKey: `key-${pair.client.id}`,
        body: "Plan",
      },
      START,
    );
    if (result.outcome !== "queued") throw new Error(result.outcome);
    const { id } = result.message;
    const read = () => db.prisma.message.findUniqueOrThrow({ where: { id } });
    return { ...pair, id, read };
  };

  /** Leaves a message as a worker that died mid-send would. */
  const abandon = (id: string) =>
    db.prisma.message.update({
      where: { id },
      data: {
        status: "SENDING",
        attempts: 1,
        lockToken: "dead-worker",
        lockedUntil: new Date(time + LEASE_MS),
      },
    });

  it("claims nothing once its deadline has passed", async () => {
    const { read } = await queue();

    const summary = await runDueMessages(db.prisma, {
      providers: { EMAIL: provider, WHATSAPP: provider },
      unsubscribeUrl: () => "https://app.example.com/u",
      files: createLocalFileStore("unused"),
      now: () => new Date(time),
      deadline: new Date(time),
    });

    expect(summary).toEqual(nothing);
    expect(await read()).toMatchObject({ status: "QUEUED", attempts: 0 });
  });

  it("sends a due message once, to the channel's address", async () => {
    const { channel, read } = await queue();

    expect(await run()).toEqual({ ...nothing, sent: 1 });
    expect(await run()).toEqual(nothing);

    expect(provider.send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ to: channel.address, body: "Plan" }),
    );
    expect(await read()).toMatchObject({ status: "SENT", attempts: 1, sentAt: START });
  });

  it("lets only one of two concurrent workers send each message", async () => {
    await Promise.all([queue(), queue(), queue()]);

    const [a, b] = await Promise.all([run(), run()]);

    expect(a.sent + b.sent).toBe(3);
    expect(provider.send).toHaveBeenCalledTimes(3);
  });

  it("backs off after a transient failure, then dead-letters it", async () => {
    provider.send.mockRejectedValue(new ProviderError("transient", "http-503"));
    const { read } = await queue();

    for (let attempt = 1; attempt < MAX_ATTEMPTS; attempt += 1) {
      expect(await run()).toEqual({ ...nothing, retried: 1 });
      const delay = retryDelayMs(attempt, 1);
      expect(await read()).toMatchObject({
        status: "QUEUED",
        lastError: "http-503",
        nextAttemptAt: new Date(time + delay),
      });
      time += delay - 1;
      expect(await run()).toEqual(nothing);
      time += 1;
    }

    expect(await run()).toEqual({ ...nothing, dead: 1 });
    expect(await read()).toMatchObject({ status: "DEAD", attempts: MAX_ATTEMPTS });
  });

  it("does not retry a permanent refusal", async () => {
    provider.send.mockRejectedValue(new ProviderError("permanent", "http-422"));
    const { read } = await queue();

    expect(await run()).toEqual({ ...nothing, failed: 1 });
    expect(await read()).toMatchObject({ status: "FAILED", lastError: "http-422" });
  });

  it.each([
    ["does not repeat", false, { ...nothing, dead: 1 }, "DEAD"],
    ["repeats", true, { ...nothing, retried: 1 }, "QUEUED"],
  ])("%s an unknown outcome (idempotent: %s)", async (_, idempotent, summary, status) => {
    provider = fakeProvider(idempotent);
    // Not a ProviderError, and its message must not be stored.
    provider.send.mockRejectedValue(new Error("socket closed sending to +447700900000"));
    const { read } = await queue();

    expect(await run()).toEqual(summary);
    const message = await read();
    expect(message.status).toBe(status);
    expect(message.lastError).not.toContain("+44");
  });

  it("waits for a lease to lapse before taking over", async () => {
    provider = fakeProvider(true);
    const { id } = await queue();
    await abandon(id);

    expect(await run()).toEqual(nothing);
    time += LEASE_MS + 1;
    expect(await run()).toEqual({ ...nothing, sent: 1 });
  });

  it("dead-letters an abandoned send it cannot safely repeat", async () => {
    const { id, read } = await queue();
    await abandon(id);
    time += LEASE_MS + 1;

    expect(await run()).toEqual({ ...nothing, dead: 1 });
    expect(provider.send).not.toHaveBeenCalled();
    expect(await read()).toMatchObject({ status: "DEAD", lastError: "outcome-unknown" });
  });

  it("records a success that arrives after the lease was lost", async () => {
    const { read } = await queue();
    let accept = () => {};
    provider.send.mockImplementation(
      () => new Promise((resolve) => (accept = () => resolve({ providerMessageId: "late" }))),
    );

    const slow = run();
    await vi.waitFor(() => expect(provider.send).toHaveBeenCalled());
    time += LEASE_MS + 1;
    expect(await run()).toEqual({ ...nothing, dead: 1 });
    accept();
    await slow;

    expect(await read()).toMatchObject({
      status: "SENT",
      providerMessageId: "late",
      lastError: null,
    });
  });

  it("ignores a failure from a worker that lost its lease", async () => {
    provider = fakeProvider(true);
    const { read } = await queue();
    let refuse = () => {};
    provider.send.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          refuse = () => reject(new ProviderError("permanent", "late-refusal"));
        }),
    );

    const slow = run();
    await vi.waitFor(() => expect(provider.send).toHaveBeenCalled());
    time += LEASE_MS + 1;
    expect(await run()).toEqual({ ...nothing, sent: 1 });
    refuse();
    await slow;

    expect(await read()).toMatchObject({ status: "SENT", lastError: null });
  });

  it("drops a message that is too old to be useful", async () => {
    const { read } = await queue();
    time += DEFAULT_TTL_MS;

    expect(await run()).toEqual({ ...nothing, dead: 1 });
    expect(provider.send).not.toHaveBeenCalled();
    expect(await read()).toMatchObject({ lastError: "expired" });
  });

  it("does not send to a client who opted out after it was queued", async () => {
    const { channel, read } = await queue();
    await db.prisma.channel.update({ where: { id: channel.id }, data: { optedOutAt: START } });

    expect(await run()).toEqual({ ...nothing, blocked: 1 });
    expect(provider.send).not.toHaveBeenCalled();
    expect(await read()).toMatchObject({ status: "BLOCKED", lastError: "OPTED_OUT" });
  });

  it("only moves a delivery status forward", async () => {
    const { read } = await queue();
    await run();
    const { providerMessageId } = await read();
    const report = (status: "DELIVERED" | "READ" | "FAILED") =>
      recordDeliveryReport(db.prisma, providerMessageId!, status);

    expect(await report("READ")).toBe(true);
    expect(await report("DELIVERED")).toBe(false);
    expect(await report("FAILED")).toBe(false);
    expect((await read()).status).toBe("READ");
    expect(await recordDeliveryReport(db.prisma, "unknown-id", "READ")).toBe(false);
  });

  it("marks a bounce as failed", async () => {
    const { read } = await queue();
    await run();

    const { providerMessageId } = await read();
    expect(await recordDeliveryReport(db.prisma, providerMessageId!, "FAILED")).toBe(true);
    expect(await read()).toMatchObject({ status: "FAILED", lastError: "undeliverable" });
  });

  it("caps the backoff and spreads it out", () => {
    expect(retryDelayMs(1, 0)).toBe(30_000);
    expect(retryDelayMs(1, 1)).toBe(60_000);
    expect(retryDelayMs(20, 1)).toBe(RETRY_MAX_MS);
  });
});
