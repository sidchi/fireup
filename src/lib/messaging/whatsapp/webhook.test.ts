import { createHmac } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createWhatsAppPair } from "@/test/factories";

import { enqueueMessage } from "../queue";
import { answerVerification, receiveWhatsAppWebhook } from "./webhook";

const APP_SECRET = "test-app-secret";
const NOW = new Date("2026-03-01T06:00:00Z");
const seconds = (date: Date) => String(Math.floor(date.getTime() / 1000));

const sign = (body: string, secret = APP_SECRET) =>
  `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

const notification = (value: Record<string, unknown>, phoneNumberId = "1000") =>
  JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: { metadata: { phone_number_id: phoneNumberId }, ...value },
          },
        ],
      },
    ],
  });

describe("webhook set-up", () => {
  const url = (query: string) => `https://app.example.com/api/webhooks/whatsapp?${query}`;
  const good = "hub.mode=subscribe&hub.verify_token=let-me-in&hub.challenge=42";

  it("echoes the challenge to whoever knows the verify token", async () => {
    const response = answerVerification("let-me-in", url(good));

    expect([response.status, await response.text()]).toEqual([200, "42"]);
  });

  it.each([
    ["a wrong token", good.replace("let-me-in", "guess"), "let-me-in", 403],
    ["another mode", good.replace("subscribe", "other"), "let-me-in", 403],
    ["no token at all", "hub.mode=subscribe&hub.challenge=42", "let-me-in", 403],
    ["an app with no token set", good, undefined, 503],
  ])("refuses %s", (_, query, token, status) => {
    expect(answerVerification(token, url(query)).status).toBe(status);
  });
});

describe("WhatsApp webhook", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  const deliver = (
    body: string,
    signature: string | null = sign(body),
    appSecret: string | undefined = APP_SECRET,
  ) =>
    receiveWhatsAppWebhook(
      db.prisma,
      { appSecret, verifyToken: undefined, phoneNumberId: "1000" },
      new Request("https://app.example.com", {
        method: "POST",
        headers: signature ? { "x-hub-signature-256": signature } : {},
        body,
      }),
      { now: NOW },
    );

  const queued = async () => {
    const pair = await createWhatsAppPair(db.prisma);
    const key = `key-${pair.client.id}`;
    const result = await enqueueMessage(db.prisma, pair.trainer.id, {
      clientProfileId: pair.client.id,
      channelId: pair.channel.id,
      idempotencyKey: key,
      body: "Plan",
    });
    if (result.outcome !== "queued") throw new Error(result.outcome);
    const { id } = result.message;
    return {
      key,
      wamid: `wamid.${pair.client.id}`,
      from: pair.channel.address.slice(1),
      update: (data: { status: "SENT" | "DEAD"; providerMessageId?: string; lastError?: string }) =>
        db.prisma.message.update({ where: { id }, data }),
      message: () => db.prisma.message.findUniqueOrThrow({ where: { id } }),
      channel: () => db.prisma.channel.findUniqueOrThrow({ where: { id: pair.channel.id } }),
    };
  };

  const status = (id: string, name: string, extra: Record<string, unknown> = {}) =>
    notification({ statuses: [{ id, status: name, timestamp: seconds(NOW), ...extra }] });

  it("moves a sent message forward, and never back", async () => {
    const sent = await queued();
    await sent.update({ status: "SENT", providerMessageId: sent.wamid });

    expect((await deliver(status(sent.wamid, "read"))).status).toBe(200);
    await deliver(status(sent.wamid, "delivered"));

    expect(await sent.message()).toMatchObject({ status: "READ" });
  });

  it("records why a message could not be delivered, as a code only", async () => {
    const sent = await queued();
    await sent.update({ status: "SENT", providerMessageId: sent.wamid });
    const errors = [{ code: 131047, title: "Re-engagement message" }];

    await deliver(status(sent.wamid, "failed", { errors }));

    expect(await sent.message()).toMatchObject({ status: "FAILED", lastError: "wa-131047" });
  });

  it.each([
    ["sent", "SENT"],
    ["delivered", "DELIVERED"],
  ])("settles a send of unknown outcome from a %s status", async (name, expected) => {
    const lost = await queued();
    await lost.update({ status: "DEAD", lastError: "outcome-unknown" });

    await deliver(status(lost.wamid, name, { biz_opaque_callback_data: lost.key }));

    expect(await lost.message()).toMatchObject({
      status: expected,
      providerMessageId: lost.wamid,
      sentAt: NOW,
      lastError: null,
    });
  });

  it("opens the window at the time of the client's message", async () => {
    const client = await queued();
    const at = new Date(NOW.getTime() - 3600_000);

    await deliver(notification({ messages: [{ from: client.from, timestamp: seconds(at) }] }));

    expect(await client.channel()).toMatchObject({ lastInboundAt: at });
  });

  it("never moves the window back, or into the future", async () => {
    const client = await queued();
    const send = (at: Date) =>
      deliver(notification({ messages: [{ from: client.from, timestamp: seconds(at) }] }));

    await send(new Date(NOW.getTime() + 3600_000));
    await send(new Date(NOW.getTime() - 3600_000));

    expect(await client.channel()).toMatchObject({ lastInboundAt: NOW });
  });

  it("ignores events for another business number", async () => {
    const client = await queued();
    const body = notification(
      { messages: [{ from: client.from, timestamp: seconds(NOW) }] },
      "2000",
    );

    expect((await deliver(body)).status).toBe(200);
    expect(await client.channel()).toMatchObject({ lastInboundAt: null });
  });

  it("changes nothing without a valid signature", async () => {
    const client = await queued();
    const body = notification({ messages: [{ from: client.from, timestamp: seconds(NOW) }] });

    for (const signature of [null, sign(body, "guess"), "sha256=zz", sign(`${body} `)]) {
      expect((await deliver(body, signature)).status).toBe(401);
    }
    expect(await client.channel()).toMatchObject({ lastInboundAt: null });
  });

  it("asks for a retry until the app secret is configured", async () => {
    expect((await deliver("{}", sign("{}"), "")).status).toBe(503);
  });

  it.each(["not json", "{}", '{"object":"page"}'])("rejects a signed %s", async (body) => {
    expect((await deliver(body)).status).toBe(400);
  });

  it("acknowledges entries it cannot read", async () => {
    const body = notification({ statuses: [{}, null], messages: [{ from: 5 }] });

    expect((await deliver(body)).status).toBe(200);
  });

  it("refuses an oversized body", async () => {
    expect((await deliver("x".repeat(3 * 1024 * 1024 + 1))).status).toBe(413);
  });
});

describe("WhatsApp webhook replies", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  it("stores a reply and hands on the file to download, again if redelivered", async () => {
    const pair = await createWhatsAppPair(db.prisma);
    const body = notification({
      messages: [
        {
          from: pair.channel.address.slice(1),
          id: "wamid.photo",
          timestamp: seconds(NOW),
          type: "image",
          image: { id: "media-9", mime_type: "image/jpeg", caption: "Breakfast" },
        },
      ],
    });
    const onMedia = vi.fn();
    const deliver = () =>
      receiveWhatsAppWebhook(
        db.prisma,
        { appSecret: APP_SECRET, verifyToken: undefined, phoneNumberId: "1000" },
        new Request("https://app.example.com", {
          method: "POST",
          headers: { "x-hub-signature-256": sign(body) },
          body,
        }),
        { now: NOW, onMedia },
      );

    await deliver();
    await deliver();

    const replies = await db.prisma.reply.findMany({ where: { channelId: pair.channel.id } });
    expect(replies).toMatchObject([{ body: "Breakfast", providerMediaId: "media-9" }]);
    expect(onMedia.mock.calls).toEqual([[[replies[0]!.id]], [[replies[0]!.id]]]);
  });

  it("names each conversation with something new once, and not for a redelivery", async () => {
    const pair = await createWhatsAppPair(db.prisma);
    const message = (id: string) => ({
      from: pair.channel.address.slice(1),
      id,
      timestamp: seconds(NOW),
      type: "text",
      text: { body: "Done" },
    });
    const body = notification({ messages: [message("wamid.r1"), message("wamid.r2")] });
    const onReplies = vi.fn();
    const deliver = () =>
      receiveWhatsAppWebhook(
        db.prisma,
        { appSecret: APP_SECRET, verifyToken: undefined, phoneNumberId: "1000" },
        new Request("https://app.example.com", {
          method: "POST",
          headers: { "x-hub-signature-256": sign(body) },
          body,
        }),
        { now: NOW, onReplies },
      );

    await deliver();
    await deliver();

    expect(onReplies.mock.calls).toEqual([[[pair.client.id]]]);
  });
});
