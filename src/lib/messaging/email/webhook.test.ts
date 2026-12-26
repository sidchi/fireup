import { createHmac } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { sendBlockReason } from "@/lib/consent";
import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createConsentedPair } from "@/test/factories";

import { enqueueMessage } from "../queue";
import { receiveResendWebhook, verifySignature } from "./webhook";

const SECRET = `whsec_${Buffer.from("test-signing-key").toString("base64")}`;
const NOW = new Date("2026-03-01T06:00:00Z");

function signed(body: string, at: Date = NOW, secret: string = SECRET) {
  const timestamp = String(Math.floor(at.getTime() / 1000));
  const key = Buffer.from(secret.replace("whsec_", ""), "base64");
  const signature = createHmac("sha256", key).update(`msg_1.${timestamp}.${body}`).digest("base64");
  return new Headers({
    "svix-id": "msg_1",
    "svix-timestamp": timestamp,
    "svix-signature": `v1,${signature}`,
  });
}

describe("webhook signatures", () => {
  // The worked example in Svix's documentation, so this is not only checked against itself.
  const example = {
    secret: "whsec_plJ3nmyCDGBKInavdOK15jsl",
    body: '{"event_type":"ping","data":{"success":true}}',
    headers: new Headers({
      "svix-id": "msg_loFOjxBNrRLzqYUf",
      "svix-timestamp": "1731705121",
      "svix-signature": "v1,rAvfW3dJ/X/qxhsaXPOyyCGmRKsaKWcsNccKXlIktD0=",
    }),
    now: new Date(1731705121_000),
  };
  const { secret, body, headers, now } = example;

  it("accepts Svix's published example", () => {
    expect(verifySignature(secret, headers, body, now)).toBe(true);
  });

  it("accepts any one of several signatures", () => {
    const rotated = new Headers(headers);
    rotated.set("svix-signature", `v1,c3RhbGU= ${headers.get("svix-signature")}`);

    expect(verifySignature(secret, rotated, body, now)).toBe(true);
  });

  it.each([
    ["an altered body", secret, headers, `${body} `, now],
    ["another secret", SECRET, headers, body, now],
    ["an empty secret", "whsec_", headers, body, now],
    ["a stale timestamp", secret, headers, body, new Date(now.getTime() + 6 * 60_000)],
    ["missing headers", secret, new Headers(), body, now],
  ])("rejects %s", (_, key, head, payload, at) => {
    expect(verifySignature(key, head, payload, at)).toBe(false);
  });
});

describe("Resend webhook", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  const event = (
    type: string,
    emailId: string,
    to: string,
    extra: { bounce?: { type: string }; at?: Date } = {},
  ) =>
    JSON.stringify({
      type,
      created_at: (extra.at ?? NOW).toISOString(),
      data: { email_id: emailId, to: [to], bounce: extra.bounce },
    });

  const deliver = (body: string, headers: Headers = signed(body), secret: string | null = SECRET) =>
    receiveResendWebhook(
      db.prisma,
      secret ?? undefined,
      new Request("https://app.example.com", { method: "POST", headers, body }),
      NOW,
    );

  /** A consented client with one plan email already accepted by the provider. */
  const sentMessage = async () => {
    const pair = await createConsentedPair(db.prisma);
    const result = await enqueueMessage(db.prisma, pair.trainer.id, {
      clientProfileId: pair.client.id,
      channelId: pair.channel.id,
      idempotencyKey: `key-${pair.client.id}`,
      body: "Plan",
    });
    if (result.outcome !== "queued") throw new Error(result.outcome);
    const emailId = `email-${pair.client.id}`;
    await db.prisma.message.update({
      where: { id: result.message.id },
      data: { status: "SENT", providerMessageId: emailId },
    });
    return {
      emailId,
      address: pair.channel.address,
      message: () => db.prisma.message.findUniqueOrThrow({ where: { id: result.message.id } }),
      channel: () => db.prisma.channel.findUniqueOrThrow({ where: { id: pair.channel.id } }),
      blocked: () =>
        sendBlockReason(db.prisma, {
          clientProfileId: pair.client.id,
          channelId: pair.channel.id,
        }),
    };
  };

  it("records a delivery", async () => {
    const sent = await sentMessage();

    const response = await deliver(event("email.delivered", sent.emailId, sent.address));

    expect(response.status).toBe(200);
    expect(await sent.message()).toMatchObject({ status: "DELIVERED" });
    expect(await sent.blocked()).toBeNull();
  });

  it("fails the message and stops mailing an address that bounces for good", async () => {
    const sent = await sentMessage();
    const bounce = { type: "Permanent" };

    await deliver(event("email.bounced", sent.emailId, sent.address.toUpperCase(), { bounce }));

    expect(await sent.message()).toMatchObject({ status: "FAILED" });
    expect(await sent.blocked()).toBe("BOUNCED");
  });

  it("keeps the address after a bounce that is not permanent", async () => {
    const sent = await sentMessage();
    const bounce = { type: "Temporary" };

    await deliver(event("email.bounced", sent.emailId, sent.address, { bounce }));

    expect(await sent.blocked()).toBeNull();
  });

  it("applies a bounce even before the send has been recorded", async () => {
    const sent = await sentMessage();

    await deliver(event("email.suppressed", "not-yet-recorded", sent.address));

    expect(await sent.blocked()).toBe("BOUNCED");
  });

  it("ignores a bounce older than the last verification", async () => {
    const sent = await sentMessage();
    const { verifiedAt } = await sent.channel();
    const at = new Date(verifiedAt!.getTime() - 1000);

    await deliver(
      event("email.bounced", sent.emailId, sent.address, { at, bounce: { type: "Permanent" } }),
    );

    expect(await sent.blocked()).toBeNull();
  });

  it("opts out an address that reports spam", async () => {
    const sent = await sentMessage();

    await deliver(event("email.complained", sent.emailId, sent.address));
    await deliver(event("email.complained", sent.emailId, sent.address));

    expect(await sent.blocked()).toBe("OPTED_OUT");
    const { id } = await sent.channel();
    expect(
      await db.prisma.consentEvent.count({ where: { channelId: id, source: "SPAM_COMPLAINT" } }),
    ).toBe(1);
  });

  it("acknowledges events it has no use for", async () => {
    const sent = await sentMessage();

    const response = await deliver(event("email.opened", sent.emailId, sent.address));

    expect(response.status).toBe(200);
    expect(await sent.message()).toMatchObject({ status: "SENT" });
  });

  it("changes nothing without a valid signature", async () => {
    const sent = await sentMessage();
    const body = event("email.complained", sent.emailId, sent.address);
    const forged = signed(body, NOW, `whsec_${Buffer.from("guess").toString("base64")}`);

    expect((await deliver(body, forged)).status).toBe(401);
    expect(await sent.blocked()).toBeNull();
  });

  it("asks for a retry until the secret is configured", async () => {
    expect((await deliver("{}", signed("{}"), null)).status).toBe(503);
  });

  it.each(["not json", "{}", '{"type":"email.delivered"}'])(
    "rejects a signed but malformed body: %s",
    async (body) => {
      expect((await deliver(body)).status).toBe(400);
    },
  );

  it("refuses an oversized body", async () => {
    expect((await deliver("x".repeat(65 * 1024))).status).toBe(413);
  });
});
