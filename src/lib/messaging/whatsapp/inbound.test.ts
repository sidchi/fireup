import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { recordConsent, sendBlockReason } from "@/lib/consent";
import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createWhatsAppPair } from "@/test/factories";

import { type InboundMessage, keywordOf, parseInbound, receiveInbound } from "./inbound";

const NOW = new Date("2026-03-01T06:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const MINUTE = 60_000;

describe("parseInbound", () => {
  const raw = (type: string, part: Record<string, unknown>, extra = {}) => ({
    from: "447700900001",
    id: "wamid.1",
    timestamp: "1772344800",
    type,
    [type]: part,
    ...extra,
  });

  it.each([
    ["text", { body: "Done!" }, "Done!"],
    ["button", { text: "Stop" }, "Stop"],
    ["interactive", { button_reply: { title: "Yes" } }, "Yes"],
    ["interactive", { list_reply: { title: "Lunch" } }, "Lunch"],
    ["location", { latitude: 1 }, "[A message of a kind fireup does not show]"],
  ])("reads a %s message", (type, part, text) => {
    expect(parseInbound(raw(type, part))).toMatchObject({ id: "wamid.1", text, media: null });
  });

  it("reads a file with its caption", () => {
    const image = { id: "media-1", mime_type: "image/jpeg", caption: "Lunch" };

    expect(parseInbound(raw("image", image))).toMatchObject({
      text: "Lunch",
      media: { id: "media-1", contentType: "image/jpeg", fileName: null },
    });
  });

  it("notes what was quoted or reacted to", () => {
    const quoted = raw("text", { body: "Ok" }, { context: { id: "wamid.ours" } });
    const reaction = raw("reaction", { emoji: "👍", message_id: "wamid.ours" });

    expect(parseInbound(quoted)).toMatchObject({ contextId: "wamid.ours" });
    expect(parseInbound(reaction)).toMatchObject({ contextId: "wamid.ours", text: "👍" });
  });

  it.each([
    ["a withdrawn reaction", raw("reaction", { message_id: "wamid.ours" })],
    ["a system notice", raw("system", { body: "changed number" })],
  ])("keeps only the time of %s", (_, message) => {
    expect(parseInbound(message)).toMatchObject({ id: null });
  });

  it("cuts a very long message", () => {
    expect(parseInbound(raw("text", { body: "a".repeat(5000) }))?.text).toHaveLength(4096);
  });
});

describe("keywordOf", () => {
  it.each(["STOP", " stop. ", "Stop  all", "Unsubscribe!", "opt out"])("stops on %o", (text) => {
    expect(keywordOf(text)).toBe("stop");
  });

  it("starts again on START", () => {
    expect(keywordOf("Start")).toBe("start");
  });

  it.each(["stop the squats", "can we start at 7?", "cancel", "", null])(
    "leaves %o to the trainer",
    (text) => {
      expect(keywordOf(text)).toBeNull();
    },
  );
});

describe("receiveInbound", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  let sequence = 0;

  /** A client with a trainer, and a way to write as them. */
  async function setUp() {
    const pair = await createWhatsAppPair(db.prisma);
    const { channel, client, user } = pair;
    const write = (text: string | null, over: Partial<InboundMessage> = {}) =>
      receiveInbound(
        db.prisma,
        {
          from: channel.address.slice(1),
          at: ago(MINUTE),
          id: `wamid.in.${++sequence}`,
          contextId: null,
          text,
          media: null,
          ...over,
        },
        NOW,
      );
    const sent = async (clientProfileId: string, sentAt: Date, sessionId?: string) => {
      const n = ++sequence;
      return db.prisma.message.create({
        data: {
          clientProfileId,
          channelId: channel.id,
          userId: user.id,
          sessionId,
          idempotencyKey: `out-${n}`,
          providerMessageId: `wamid.out.${n}`,
          body: "Plan",
          status: "SENT",
          sentAt,
        },
      });
    };
    const session = async () => {
      const plan = await db.prisma.plan.create({
        data: { clientProfileId: client.id, title: "Plan" },
      });
      return db.prisma.session.create({ data: { planId: plan.id, title: "Legs" } });
    };
    /** The same person, also a client of a second trainer they agreed to hear from. */
    const secondTrainer = async () => {
      const other = await createWhatsAppPair(db.prisma);
      const profile = await db.prisma.clientProfile.create({
        data: { trainerId: other.trainer.id, userId: user.id },
      });
      await recordConsent(db.prisma, {
        clientProfileId: profile.id,
        channelId: channel.id,
        action: "GRANTED",
        source: "SETTINGS",
        policyVersion: "test-1",
      });
      return profile;
    };
    const replies = () =>
      db.prisma.reply.findMany({
        where: { channelId: channel.id },
        orderBy: { providerMessageId: "asc" },
      });
    const blocked = (clientProfileId = client.id) =>
      sendBlockReason(db.prisma, { clientProfileId, channelId: channel.id });
    return { ...pair, write, sent, session, secondTrainer, replies, blocked };
  }

  it("stores a reply against the latest session sent", async () => {
    const t = await setUp();
    const session = await t.session();
    await t.sent(t.client.id, ago(3 * MINUTE));
    await t.sent(t.client.id, ago(2 * MINUTE), session.id);

    await t.write("Done, felt good");

    expect(await t.replies()).toMatchObject([
      {
        clientProfileId: t.client.id,
        sessionId: session.id,
        inReplyToId: null,
        body: "Done, felt good",
        receivedAt: ago(MINUTE),
      },
    ]);
  });

  it("prefers the message the client quoted", async () => {
    const t = await setUp();
    const session = await t.session();
    const older = await t.sent(t.client.id, ago(3 * MINUTE), session.id);
    await t.sent(t.client.id, ago(2 * MINUTE));

    await t.write("About this one", { contextId: older.providerMessageId });

    expect(await t.replies()).toMatchObject([{ sessionId: session.id, inReplyToId: older.id }]);
  });

  it("goes to whoever wrote to the client last, and to nobody else", async () => {
    const t = await setUp();
    const other = await t.secondTrainer();
    await t.sent(t.client.id, ago(5 * MINUTE));
    await t.sent(other.id, ago(3 * MINUTE));
    // Sent after the client wrote: it cannot be what they were answering.
    await t.sent(t.client.id, NOW);

    await t.write("Had dal for lunch", { at: ago(2 * MINUTE) });

    expect(await t.replies()).toMatchObject([{ clientProfileId: other.id }]);
  });

  it("takes a first message to the only trainer", async () => {
    const t = await setUp();

    await t.write("Hello");

    expect(await t.replies()).toMatchObject([{ clientProfileId: t.client.id, sessionId: null }]);
  });

  it("does not guess between two trainers, but still obeys STOP", async () => {
    const t = await setUp();
    const other = await t.secondTrainer();

    await t.write("STOP");

    expect(await t.replies()).toEqual([]);
    expect(await t.blocked()).toBe("OPTED_OUT");
    expect(await t.blocked(other.id)).toBe("OPTED_OUT");
  });

  it("stores a redelivered message once", async () => {
    const t = await setUp();

    await t.write("Once", { id: "wamid.same" });
    await t.write("Once", { id: "wamid.same" });

    expect(await t.replies()).toHaveLength(1);
  });

  it("opts out on STOP, keeps the message, and records why", async () => {
    const t = await setUp();

    await t.write("Stop");

    expect(await t.blocked()).toBe("OPTED_OUT");
    expect(await t.replies()).toHaveLength(1);
    const events = await db.prisma.consentEvent.findMany({ where: { channelId: t.channel.id } });
    expect(events).toContainEqual(
      expect.objectContaining({ action: "REVOKED", source: "INBOUND_KEYWORD" }),
    );
  });

  it("opts back in on START", async () => {
    const t = await setUp();

    await t.write("STOP", { at: ago(2 * MINUTE) });
    await t.write("START", { at: ago(MINUTE) });

    expect(await t.blocked()).toBeNull();
  });

  it("ignores a START that was written before the latest STOP", async () => {
    const t = await setUp();

    await t.write("STOP", { at: ago(MINUTE) });
    await t.write("START", { at: ago(2 * MINUTE) });

    expect(await t.blocked()).toBe("OPTED_OUT");
  });

  it("measures a late START against the latest of several STOPs", async () => {
    const t = await setUp();

    await t.write("STOP", { at: ago(3 * MINUTE) });
    await t.write("STOP", { at: ago(MINUTE) });
    await t.write("START", { at: ago(2 * MINUTE) });

    expect(await t.blocked()).toBe("OPTED_OUT");
  });

  it("does not let a redelivered STOP undo a later START", async () => {
    const t = await setUp();
    const stop = { id: "wamid.stop", at: ago(2 * MINUTE) };

    await t.write("STOP", stop);
    await t.write("START", { at: ago(MINUTE) });
    await t.write("STOP", stop);

    expect(await t.blocked()).toBeNull();
  });

  it("does not restore consent that was withdrawn another way", async () => {
    const t = await setUp();
    await recordConsent(db.prisma, {
      clientProfileId: t.client.id,
      channelId: t.channel.id,
      action: "REVOKED",
      source: "SETTINGS",
      policyVersion: "test-1",
    });

    await t.write("STOP", { at: ago(2 * MINUTE) });
    await t.write("START", { at: ago(MINUTE) });

    expect(await t.blocked()).toBe("NO_CONSENT");
  });

  it("stores nothing from a number nobody has verified", async () => {
    const t = await setUp();
    await db.prisma.channel.update({ where: { id: t.channel.id }, data: { verifiedAt: null } });

    await t.write("Hello");

    expect(await t.replies()).toEqual([]);
  });

  it("notes a file for download, up to a daily limit", async () => {
    const t = await setUp();
    const media = { id: "media-1", contentType: "image/jpeg", fileName: null };

    const ids = [];
    for (let i = 0; i < 31; i += 1) ids.push(await t.write(null, { media }));

    expect(ids.filter(Boolean)).toHaveLength(30);
    const replies = await t.replies();
    expect(replies.filter((r) => r.mediaError === "daily-limit")).toHaveLength(1);
  });
});
