/** From a scheduled date to what the provider is handed, through the queue and the worker. */
import { randomUUID } from "node:crypto";

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { optOutChannel } from "@/lib/consent";
import type { FileStore } from "@/lib/files/store";
import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createWhatsAppPair } from "@/test/factories";

import type { ChannelProvider } from "../provider";
import { enqueueMessage } from "../queue";
import { runDueMessages } from "../worker";
import { enqueuePlanWhatsApp } from "./plan-whatsapp";

const NOW = new Date("2026-03-01T06:00:00Z");
/** Files are due a moment after the plan. */
const LATER = new Date(NOW.getTime() + 60_000);

describe("WhatsApp plan messages", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());
  afterEach(() => db.prisma.message.deleteMany());

  const blobs = new Map<string, Uint8Array<ArrayBuffer>>();
  const files: FileStore = {
    put: async (key, bytes) => void blobs.set(key, new Uint8Array(bytes)),
    get: async (key) => blobs.get(key) ?? null,
    delete: async (keys) => keys.forEach((key) => blobs.delete(key)),
  };

  async function scheduled({ lastInboundAt }: { lastInboundAt?: Date } = {}) {
    const pair = await createWhatsAppPair(db.prisma);
    await db.prisma.channel.update({ where: { id: pair.channel.id }, data: { lastInboundAt } });
    const storageKey = `attachments/${randomUUID()}`;
    await files.put(storageKey, new TextEncoder().encode("%PDF-1.7"), "application/pdf");
    const session = await db.prisma.session.create({
      data: {
        title: "Leg day",
        plan: { create: { title: "Strength", clientProfileId: pair.client.id } },
        items: { create: { position: 0, kind: "EXERCISE", title: "Squats" } },
        attachments: {
          create: {
            storageKey,
            fileName: "form.pdf",
            contentType: "application/pdf",
            sizeBytes: 8,
          },
        },
        occurrences: { create: { slotDate: "2026-03-02", startsAt: LATER } },
      },
      include: { occurrences: true, attachments: true },
    });
    return {
      ...pair,
      storageKey,
      occurrenceId: session.occurrences[0]!.id,
      attachmentId: session.attachments[0]!.id,
      enqueue: () =>
        enqueuePlanWhatsApp(db.prisma, pair.trainer.id, session.occurrences[0]!.id, NOW),
    };
  }

  async function run(at: Date = LATER) {
    const send = vi.fn<ChannelProvider["send"]>(async () => ({ providerMessageId: randomUUID() }));
    const provider = { idempotent: false, send };
    const summary = await runDueMessages(db.prisma, {
      providers: { EMAIL: provider, WHATSAPP: provider },
      unsubscribeUrl: () => "unused",
      files,
      now: () => at,
    });
    return { summary, sent: send.mock.calls.map(([message]) => message) };
  }

  it("queues the plan and each file once", async () => {
    const plan = await scheduled();

    expect((await plan.enqueue()).outcome).toBe("queued");
    expect((await plan.enqueue()).outcome).toBe("duplicate");

    expect(await db.prisma.message.count()).toBe(2);
  });

  it("sends templates to someone who has not written in a day, the plan first", async () => {
    const plan = await scheduled();
    await plan.enqueue();

    const { summary, sent } = await run();

    expect(summary).toMatchObject({ sent: 2 });
    expect(sent[0]).toMatchObject({
      to: plan.channel.address,
      template: { name: "fireup_session_plan", language: "en" },
      media: null,
    });
    expect(sent[1]).toMatchObject({
      template: { name: "fireup_plan_document" },
      media: { fileName: "form.pdf", contentType: "application/pdf" },
    });
    expect(new TextDecoder().decode(sent[1]!.media!.bytes)).toBe("%PDF-1.7");
  });

  it("sends free-form text inside the window", async () => {
    const plan = await scheduled({ lastInboundAt: NOW });
    await plan.enqueue();

    const { sent } = await run();

    expect(sent.map((message) => message.template)).toEqual([null, null]);
    expect(sent[0]!.body).toContain("1. Squats");
  });

  it("decides by the window at send time, not at queue time", async () => {
    const plan = await scheduled({ lastInboundAt: new Date(NOW.getTime() - 23 * 3600_000) });
    await plan.enqueue();

    const { sent } = await run(new Date(NOW.getTime() + 2 * 3600_000));

    expect(sent.every((message) => message.template !== null)).toBe(true);
  });

  it("fails a message with no template once the window is shut", async () => {
    const plan = await scheduled();
    await plan.enqueue();
    await db.prisma.message.updateMany({ data: { templateName: null } });

    const { summary, sent } = await run();

    expect([summary.failed, sent.length]).toEqual([2, 0]);
    const messages = await db.prisma.message.findMany();
    expect(messages.map((m) => m.lastError)).toEqual(["window-closed", "window-closed"]);
  });

  it("does not send a file message without its file", async () => {
    const plan = await scheduled();
    await plan.enqueue();
    await db.prisma.attachment.delete({ where: { id: plan.attachmentId } });

    const { summary, sent } = await run();

    expect(summary).toMatchObject({ sent: 1, failed: 1 });
    expect(sent).toHaveLength(1);
  });

  it("retries later when the file cannot be read", async () => {
    const plan = await scheduled();
    await plan.enqueue();
    const get = vi.spyOn(files, "get").mockRejectedValueOnce(new Error("storage down"));

    const { summary } = await run();
    get.mockRestore();

    expect(summary).toMatchObject({ sent: 1, retried: 1 });
  });

  it("completes a run that stopped after the files", async () => {
    const plan = await scheduled();
    await plan.enqueue();
    await db.prisma.message.delete({
      where: { idempotencyKey: `occurrence:${plan.occurrenceId}:WHATSAPP` },
    });
    await db.prisma.session.updateMany({ data: { title: "Renamed" } });

    expect((await plan.enqueue()).outcome).toBe("queued");
    expect(await db.prisma.message.count()).toBe(2);
  });

  it("queues nothing for someone who opted out", async () => {
    const plan = await scheduled();
    await optOutChannel(db.prisma, plan.channel.id, "INBOUND_KEYWORD");

    expect(await plan.enqueue()).toEqual({ outcome: "blocked", reason: "OPTED_OUT" });
    expect(await db.prisma.message.count()).toBe(0);
  });

  it("queues nothing for a skipped date, another trainer or a client without WhatsApp", async () => {
    const plan = await scheduled();
    const other = await scheduled();

    expect(await enqueuePlanWhatsApp(db.prisma, other.trainer.id, plan.occurrenceId, NOW)).toEqual({
      outcome: "not-found",
    });

    await db.prisma.occurrence.update({
      where: { id: plan.occurrenceId },
      data: { status: "SKIPPED" },
    });
    expect(await plan.enqueue()).toEqual({ outcome: "not-scheduled" });

    await db.prisma.channel.delete({ where: { id: other.channel.id } });
    expect(await other.enqueue()).toEqual({ outcome: "no-whatsapp-channel" });
  });

  it("refuses a file that is not on the message's session", async () => {
    const plan = await scheduled();
    const other = await scheduled();
    const { sessionId } = await db.prisma.occurrence.findUniqueOrThrow({
      where: { id: plan.occurrenceId },
    });

    const result = await enqueueMessage(db.prisma, plan.trainer.id, {
      clientProfileId: plan.client.id,
      channelId: plan.channel.id,
      sessionId,
      idempotencyKey: "someone-elses-file",
      body: "x",
      mediaAttachmentId: other.attachmentId,
    });

    expect(result).toEqual({ outcome: "not-found" });
  });
});
