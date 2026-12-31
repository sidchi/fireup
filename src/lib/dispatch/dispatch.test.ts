import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createLocalFileStore } from "@/lib/files/local";
import {
  type ChannelProvider,
  type ChannelProviders,
  ProviderError,
} from "@/lib/messaging/provider";
import type { MediaSource } from "@/lib/messaging/whatsapp/media";
import { saveDevice } from "@/lib/push/devices";
import { setSkipped } from "@/lib/schedule/schedules";
import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createConsentedPair, createPair, createWhatsAppPair } from "@/test/factories";
import { createMemorySender, fakeSubscription } from "@/test/push";

import { LATE_LIMIT_MS, queueDuePlans } from "./due";
import { handleDispatch } from "./http";
import { findUsage } from "./quota";
import { runDispatch } from "./run";

const DUE = new Date("2026-03-02T07:00:00Z");
const NOW = new Date("2026-03-02T07:02:00Z");
const links = { origin: "https://app.example.com", secret: "test-secret" };

type Pair = Awaited<ReturnType<typeof createPair>>;

describe("the dispatcher", () => {
  let db: TestDatabase;
  let time: number;
  const send = vi.fn<ChannelProvider["send"]>(async (message) => ({
    providerMessageId: `id-${message.idempotencyKey}`,
  }));
  const provider = { idempotent: true, send };
  const providers: ChannelProviders = { EMAIL: provider, WHATSAPP: provider };
  const now = () => new Date(time);

  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());
  beforeEach(() => {
    time = NOW.getTime();
    send.mockClear();
  });
  // A run looks at everything that is due, so one test's leftovers would reach the next.
  afterEach(async () => {
    await db.prisma.user.deleteMany();
    await db.prisma.rateLimitWindow.deleteMany();
  });

  const run = (media: MediaSource | null = null) =>
    runDispatch(db.prisma, {
      links,
      providers,
      files: createLocalFileStore("unused"),
      media,
      now,
    });

  const queue = (options: { pageSize?: number; deadline?: Date } = {}) =>
    queueDuePlans(db.prisma, {
      links,
      now,
      deadline: new Date(time + 60_000),
      ...options,
    });

  /** A session for this client with one date. */
  async function schedule(pair: Pair, startsAt = DUE) {
    const plan = await db.prisma.plan.create({
      data: { clientProfileId: pair.client.id, title: "Strength" },
    });
    const session = await db.prisma.session.create({
      data: { planId: plan.id, title: "Lower body" },
    });
    const occurrence = await db.prisma.occurrence.create({
      data: { sessionId: session.id, slotDate: "2026-03-02", startsAt },
    });
    return { session, occurrence };
  }

  const usage = (pair: Pair) => findUsage(db.prisma, pair.trainer.id, now());
  const setQuota = (pair: Pair, monthlyMessageQuota: number) =>
    db.prisma.trainerProfile.update({
      where: { id: pair.trainer.id },
      data: { monthlyMessageQuota },
    });
  const attach = (sessionId: string) =>
    db.prisma.attachment.create({
      data: {
        sessionId,
        storageKey: `files/${sessionId}`,
        fileName: "plan.pdf",
        contentType: "application/pdf",
        sizeBytes: 10,
      },
    });

  it("sends nothing and charges nothing for a suspended trainer", async () => {
    const pair = await createConsentedPair(db.prisma);
    await schedule(pair);
    await db.prisma.user.update({
      where: { id: pair.trainer.userId },
      data: { suspendedAt: NOW },
    });

    const summary = await run();
    expect(summary.due).toMatchObject({ queued: 0, blocked: 1 });
    expect(send).not.toHaveBeenCalled();
    expect((await usage(pair)).used).toBe(0);
  });

  it("tells a client's device once that the plan is due, where push is set up", async () => {
    const pair = await createConsentedPair(db.prisma);
    await schedule(pair);
    await saveDevice(db.prisma, pair.user.id, fakeSubscription());
    const { sender, sent } = createMemorySender();
    const deps = { links, providers, files: createLocalFileStore("unused"), media: null, now };

    expect((await runDispatch(db.prisma, deps)).pushed).toBeNull();
    expect((await runDispatch(db.prisma, { ...deps, push: sender })).pushed).toBe(1);
    expect((await runDispatch(db.prisma, { ...deps, push: sender })).pushed).toBe(0);
    expect(sent).toHaveLength(1);
  });

  it("sends a due date once, however many times it runs", async () => {
    const pair = await createConsentedPair(db.prisma);
    await schedule(pair);

    const first = await run();
    const second = await run();

    expect(first.due).toMatchObject({ queued: 1, errors: 0, maxLagMs: 120_000 });
    expect(first.sent).toMatchObject({ sent: 1 });
    expect(second.due).toMatchObject({ queued: 0 });
    expect(send).toHaveBeenCalledTimes(1);
    expect(await usage(pair)).toEqual({ used: 1, quota: 500 });
  });

  it("charges and sends once when runs overlap", async () => {
    const pair = await createConsentedPair(db.prisma);
    for (let i = 0; i < 3; i += 1) await schedule(pair);

    const results = await Promise.all([run(), run(), run()]);
    await run();

    expect(results.flatMap((result) => result.failed)).toEqual([]);
    expect(await db.prisma.message.count()).toBe(3);
    expect(send).toHaveBeenCalledTimes(3);
    expect(await usage(pair)).toMatchObject({ used: 3 });
  });

  it("leaves dates that are early, too old, skipped or already done", async () => {
    const pair = await createConsentedPair(db.prisma);
    await schedule(pair, new Date(NOW.getTime() + 1));
    await schedule(pair, new Date(NOW.getTime() - LATE_LIMIT_MS));
    const skipped = await schedule(pair);
    await db.prisma.occurrence.update({
      where: { id: skipped.occurrence.id },
      data: { status: "SKIPPED" },
    });
    const done = await schedule(pair);
    await db.prisma.occurrence.update({
      where: { id: done.occurrence.id },
      data: { status: "COMPLETED", completedAt: NOW },
    });

    expect((await run()).due).toMatchObject({ queued: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  it("cannot have a queued date skipped from under it", async () => {
    const pair = await createConsentedPair(db.prisma);
    const { occurrence } = await schedule(pair);
    await queue();

    const result = await setSkipped(db.prisma, pair.trainer.id, occurrence.id, true, now());

    expect(result).toMatchObject({ changed: false });
  });

  it("finishes a claim an earlier run left open, without charging again", async () => {
    const pair = await createConsentedPair(db.prisma);
    await schedule(pair);
    await queue();
    // As if that run had died after claiming and before queueing.
    await db.prisma.message.deleteMany();
    await db.prisma.dispatch.updateMany({ data: { queuedAt: null } });

    expect(await queue()).toMatchObject({ queued: 1 });
    expect(await db.prisma.message.count()).toBe(1);
    expect(await usage(pair)).toMatchObject({ used: 1 });
  });

  it("stops at the monthly allowance, and resumes when it is raised", async () => {
    const pair = await createConsentedPair(db.prisma);
    await setQuota(pair, 1);
    await schedule(pair);
    await schedule(pair);

    expect(await queue()).toMatchObject({ queued: 1, overQuota: 1 });
    expect(await usage(pair)).toEqual({ used: 1, quota: 1 });

    await setQuota(pair, 2);
    expect(await queue()).toMatchObject({ queued: 1, overQuota: 0 });
  });

  it("keeps one trainer's allowance from another's", async () => {
    const full = await createConsentedPair(db.prisma);
    const other = await createConsentedPair(db.prisma);
    await setQuota(full, 0);
    await schedule(full);
    await schedule(other);

    expect(await queue()).toMatchObject({ queued: 1, overQuota: 1 });
    expect(await usage(other)).toMatchObject({ used: 1 });
  });

  it("charges WhatsApp for each file, and sends them all in the same run", async () => {
    const pair = await createWhatsAppPair(db.prisma);
    const { session } = await schedule(pair);
    await attach(session.id);

    const summary = await run();

    expect(await db.prisma.message.count()).toBe(2);
    // The file is missing from the store, so it fails for good; the plan still goes.
    expect(summary.sent).toMatchObject({ sent: 1, failed: 1 });
    expect(await usage(pair)).toMatchObject({ used: 2 });
  });

  it("holds the whole plan if its files do not all fit the allowance", async () => {
    const pair = await createWhatsAppPair(db.prisma);
    await setQuota(pair, 1);
    const { session } = await schedule(pair);
    await attach(session.id);

    expect(await queue()).toMatchObject({ queued: 0, overQuota: 1 });
    expect(await db.prisma.message.count()).toBe(0);
    expect(await usage(pair)).toMatchObject({ used: 0 });
  });

  it("costs nothing for a client who may not be messaged", async () => {
    const pair = await createPair(db.prisma);
    await schedule(pair);

    expect(await queue()).toMatchObject({ queued: 0, blocked: 1 });
    expect(await usage(pair)).toMatchObject({ used: 0 });
  });

  it("gives the charge back if there turns out to be nothing to send", async () => {
    const pair = await createConsentedPair(db.prisma);
    const { occurrence } = await schedule(pair);
    await queue();
    await db.prisma.message.deleteMany();
    await db.prisma.dispatch.updateMany({ data: { queuedAt: null } });
    await db.prisma.channel.update({
      where: { id: pair.channel.id },
      data: { optedOutAt: NOW },
    });

    expect(await queue()).toMatchObject({ queued: 0, blocked: 1 });
    expect(await usage(pair)).toMatchObject({ used: 0 });
    expect(await db.prisma.dispatch.count({ where: { occurrenceId: occurrence.id } })).toBe(0);
  });

  it("reaches every due date across pages", async () => {
    const pair = await createConsentedPair(db.prisma);
    for (let i = 0; i < 5; i += 1) await schedule(pair);

    expect(await queue({ pageSize: 2 })).toMatchObject({ queued: 5, truncated: false });
  });

  it("says when it ran out of time", async () => {
    const pair = await createConsentedPair(db.prisma);
    await schedule(pair);

    expect(await queue({ deadline: now() })).toMatchObject({ queued: 0, truncated: true });
  });

  it("retries client files that are still waiting", async () => {
    const pair = await createWhatsAppPair(db.prisma);
    await db.prisma.reply.create({
      data: {
        clientProfileId: pair.client.id,
        channelId: pair.channel.id,
        userId: pair.user.id,
        providerMessageId: "wamid.test",
        providerMediaId: "media-1",
      },
    });
    const download = vi.fn<MediaSource["download"]>(async () => {
      throw new ProviderError("transient", "http-503");
    });

    expect((await run({ download })).files).toEqual({ stored: 0, rejected: 0, pending: 1 });
    expect(download).toHaveBeenCalledOnce();
  });

  it("runs the other phases when one fails", async () => {
    const pair = await createConsentedPair(db.prisma);
    await schedule(pair);
    await queue();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = vi
      .spyOn(db.prisma.occurrence, "findMany")
      .mockRejectedValueOnce(new Error("database unavailable"));

    const summary = await run();
    broken.mockRestore();

    expect(summary.failed).toEqual(["queue"]);
    expect(summary.sent).toMatchObject({ sent: 1 });
    expect(summary.waiting).toBe(0);
  });

  it("moves weekly schedules forward once an hour", async () => {
    const pair = await createConsentedPair(db.prisma);
    const { session } = await schedule(pair);
    await db.prisma.schedule.create({
      data: {
        sessionId: session.id,
        frequency: "WEEKLY",
        timeZone: "UTC",
        startDate: "2026-03-09",
        minute: 420,
        weekdays: 1,
      },
    });

    expect((await run()).datesAdded).toBe(8);
    time += 60_000;
    expect((await run()).datesAdded).toBeNull();
  });
});

describe("starting a run over HTTP", () => {
  const summary = {
    runId: "run",
    durationMs: 1,
    due: null,
    sent: null,
    waiting: 0,
    datesAdded: null,
    files: null,
    pushed: null,
    purged: null,
    failed: [] as string[],
  };
  const run = vi.fn(async () => summary);
  const log = vi.fn();
  const call = (secret: string | undefined, authorization?: string) =>
    handleDispatch(
      new Request("https://app.example.com/api/cron/dispatch", {
        headers: authorization ? { authorization } : {},
      }),
      secret,
      run,
      log,
    );

  beforeEach(() => {
    run.mockClear();
    log.mockClear();
  });

  it("refuses everyone until a secret is set", async () => {
    expect((await call(undefined, "Bearer undefined")).status).toBe(503);
    expect((await call("", "Bearer ")).status).toBe(503);
    expect(run).not.toHaveBeenCalled();
  });

  it("refuses a missing or wrong secret", async () => {
    expect((await call("right")).status).toBe(401);
    expect((await call("right", "Bearer wrong")).status).toBe(401);
    expect((await call("right", "right")).status).toBe(401);
    expect(run).not.toHaveBeenCalled();
  });

  it("returns the summary, and fails if a phase did", async () => {
    expect((await call("right", "Bearer right")).status).toBe(200);
    expect(JSON.parse(log.mock.calls[0]![0] as string)).toMatchObject({ event: "dispatch" });

    run.mockResolvedValueOnce({ ...summary, failed: ["send"] });
    expect((await call("right", "Bearer right")).status).toBe(500);
  });
});
