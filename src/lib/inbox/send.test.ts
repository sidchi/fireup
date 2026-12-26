import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { optOutChannel } from "@/lib/consent";
import {
  type ChannelProvider,
  type OutboundMessage,
  ProviderError,
} from "@/lib/messaging/provider";
import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createConsentedPair, createWhatsAppPair } from "@/test/factories";
import { createMemoryFileStore } from "@/test/file-store";

import { MAX_REPLY_CHARS, type SendDeps, sendTrainerReply, type TrainerReply } from "./send";

const NOW = new Date("2026-03-02T06:00:00Z");
const LINKS = { origin: "https://fireup.example", secret: "test-secret" };

describe("sendTrainerReply", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  async function setUp(create = createWhatsAppPair, fail?: ProviderError) {
    const pair = await create(db.prisma);
    const sent: OutboundMessage[] = [];
    const provider: ChannelProvider = {
      idempotent: false,
      async send(message) {
        if (fail) throw fail;
        sent.push(message);
        return { providerMessageId: `test-${randomUUID()}` };
      },
    };
    const deps: SendDeps = {
      links: LINKS,
      providers: { EMAIL: provider, WHATSAPP: provider },
      files: createMemoryFileStore(),
      unsubscribeUrl: (id) => `https://fireup.example/api/unsubscribe/${id}`,
    };
    const send = (over: Partial<TrainerReply> = {}) =>
      sendTrainerReply(
        db.prisma,
        pair.trainer.id,
        {
          clientProfileId: pair.client.id,
          channel: pair.channel.type,
          text: "Well done!",
          nonce: randomUUID(),
          ...over,
        },
        deps,
        NOW,
      );
    // As the webhook leaves things: the reply, and the time on the number.
    const wrote = async (receivedAt = NOW) => {
      await db.prisma.channel.update({
        where: { id: pair.channel.id },
        data: { lastInboundAt: receivedAt },
      });
      await db.prisma.reply.create({
        data: {
          clientProfileId: pair.client.id,
          channelId: pair.channel.id,
          userId: pair.user.id,
          providerMessageId: `wamid.s.${randomUUID()}`,
          body: "Done",
          receivedAt,
        },
      });
    };
    const queued = () => db.prisma.message.count({ where: { clientProfileId: pair.client.id } });
    return { ...pair, send, sent, wrote, queued };
  }

  it("sends a WhatsApp reply at once, under the business name", async () => {
    const t = await setUp();
    await t.wrote();

    expect(await t.send({ text: "  Well done!\r\nSee you Friday " })).toEqual({ outcome: "sent" });

    expect(t.sent).toMatchObject([
      {
        to: t.channel.address,
        body: `*${t.trainer.businessName}*\nWell done!\nSee you Friday`,
        template: null,
      },
    ]);
  });

  it("sends a form posted twice once", async () => {
    const t = await setUp();
    await t.wrote();
    const nonce = randomUUID();

    const results = await Promise.all([t.send({ nonce }), t.send({ nonce })]);

    expect(results.map((r) => r.outcome)).not.toContain("rejected");
    expect(t.sent).toHaveLength(1);
    expect(await t.send({ nonce, text: "Something else" })).toEqual({
      outcome: "rejected",
      reason: "invalid",
    });
  });

  it("leaves other queued messages for the dispatcher", async () => {
    const t = await setUp(createConsentedPair);
    const other = await db.prisma.message.create({
      data: {
        clientProfileId: t.client.id,
        channelId: t.channel.id,
        userId: t.user.id,
        idempotencyKey: `due-${randomUUID()}`,
        body: "A plan",
        nextAttemptAt: new Date(0),
      },
    });

    await t.send();

    expect(t.sent).toHaveLength(1);
    const after = await db.prisma.message.findUniqueOrThrow({ where: { id: other.id } });
    expect(after.status).toBe("QUEUED");
  });

  it("escapes an email and lets the client unsubscribe", async () => {
    const t = await setUp(createConsentedPair);

    expect(await t.send({ text: "<b>Hydrate</b>" })).toEqual({ outcome: "sent" });

    const [message] = t.sent;
    expect(message?.subject).toBe(`A message from ${t.trainer.businessName}`);
    expect(message?.body).toContain("<b>Hydrate</b>");
    expect(message?.body).toContain(`${LINKS.origin}/unsubscribe/${t.channel.id}.`);
    expect(message?.html).toContain("&lt;b&gt;Hydrate&lt;/b&gt;");
    expect(message?.html).not.toContain("<b>");
  });

  it("refuses WhatsApp once the window has closed", async () => {
    const t = await setUp();
    await t.wrote(new Date(NOW.getTime() - 25 * 60 * 60_000));

    expect(await t.send()).toEqual({ outcome: "rejected", reason: "WINDOW_CLOSED" });
    expect(await t.queued()).toBe(0);
  });

  it("refuses a client who opted out", async () => {
    const t = await setUp();
    await t.wrote();
    await optOutChannel(db.prisma, t.channel.id, "INBOUND_KEYWORD", NOW);

    expect(await t.send()).toEqual({ outcome: "rejected", reason: "OPTED_OUT" });
    expect(t.sent).toEqual([]);
  });

  it("refuses another trainer's client", async () => {
    const t = await setUp();
    const other = await setUp();
    await other.wrote();

    expect(await t.send({ clientProfileId: other.client.id, channel: "WHATSAPP" })).toEqual({
      outcome: "rejected",
      reason: "not-found",
    });
    expect(await other.queued()).toBe(0);
  });

  it.each([
    ["empty", { text: "  \n " }],
    ["too-long", { text: "a".repeat(MAX_REPLY_CHARS + 1) }],
    ["invalid", { nonce: "1" }],
    ["invalid", { channel: "PIGEON" as never }],
    ["NO_CONSENT", { channel: "EMAIL" as const }],
  ])("rejects with %s", async (reason, over) => {
    const t = await setUp();

    expect(await t.send(over)).toEqual({ outcome: "rejected", reason });
  });

  it("says when a send is waiting to be retried, or has failed", async () => {
    const busy = await setUp(createConsentedPair, new ProviderError("transient", "http-429"));
    const bad = await setUp(createConsentedPair, new ProviderError("permanent", "http-422"));

    expect(await busy.send()).toEqual({ outcome: "pending" });
    expect(await bad.send()).toEqual({ outcome: "failed" });
  });

  it("limits how many a trainer can send in a day", async () => {
    const t = await setUp(createConsentedPair);
    await t.send();
    // As if 199 more had gone out in the same window.
    await db.prisma.rateLimitWindow.updateMany({ data: { count: 200 } });

    expect(await t.send()).toEqual({ outcome: "rejected", reason: "limit" });
  });
});
