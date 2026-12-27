import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { recordConsent } from "@/lib/consent";
import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createConsentedPair, createWhatsAppPair } from "@/test/factories";

import {
  countUnread,
  findThread,
  listConversations,
  markRead,
  withoutUnsubscribeLine,
} from "./conversations";

const NOW = new Date("2026-03-02T06:00:00Z");
const HOUR = 60 * 60_000;
const ago = (ms: number) => new Date(NOW.getTime() - ms);

describe("withoutUnsubscribeLine", () => {
  it("drops the client's unsubscribe link and keeps the rest", () => {
    const body = "Hi,\n\nSquats\nUnsubscribe: https://fireup.example/unsubscribe/abc.def";

    expect(withoutUnsubscribeLine(body)).toBe("Hi,\n\nSquats");
    expect(withoutUnsubscribeLine("Unsubscribe: me from burpees")).toBe(
      "Unsubscribe: me from burpees",
    );
  });
});

describe("conversations", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  let sequence = 0;

  async function setUp(create = createWhatsAppPair) {
    const pair = await create(db.prisma);
    const base = { clientProfileId: pair.client.id, channelId: pair.channel.id };
    const sent = (body: string, sentAt: Date) =>
      db.prisma.message.create({
        data: {
          ...base,
          userId: pair.user.id,
          idempotencyKey: `c-${++sequence}`,
          body,
          status: "SENT",
          sentAt,
          createdAt: sentAt,
        },
      });
    const received = (body: string | null, receivedAt: Date, data: object = {}) =>
      db.prisma.reply.create({
        data: {
          ...base,
          userId: pair.user.id,
          providerMessageId: `wamid.c.${++sequence}`,
          body,
          receivedAt,
          ...data,
        },
      });
    return { ...pair, sent, received };
  }

  it("interleaves what was sent and received, oldest first", async () => {
    const t = await setUp();
    await t.received("Done!", ago(HOUR));
    await t.sent("Your plan", ago(2 * HOUR));
    await t.received(null, ago(HOUR / 2), {
      mediaKey: "replies/a",
      mediaContentType: "image/jpeg",
      mediaFileName: "lunch.jpg",
    });

    const thread = await findThread(db.prisma, t.trainer.id, t.client.id, NOW);

    expect(thread?.entries).toMatchObject([
      { from: "trainer", body: "Your plan", status: "SENT" },
      { from: "client", body: "Done!", unread: true, file: null },
      { from: "client", file: { state: "ready", name: "lunch.jpg", isImage: true } },
    ]);
    expect(thread?.options).toEqual([{ channel: "WHATSAPP", unavailable: null }]);
  });

  it("says why a file is not there", async () => {
    const t = await setUp();
    await t.received(null, ago(2 * HOUR), { providerMediaId: "media-1" });
    await t.received(null, ago(HOUR), { mediaError: "type" });

    const thread = await findThread(db.prisma, t.trainer.id, t.client.id, NOW);

    expect(thread?.entries).toMatchObject([
      { file: { state: "waiting" } },
      { file: { state: "unavailable" } },
    ]);
  });

  it("closes WhatsApp a day after the last reply this trainer got", async () => {
    const t = await setUp();
    await t.received("Old", ago(30 * HOUR));
    // The client has since written to someone else on the shared number.
    await db.prisma.channel.update({ where: { id: t.channel.id }, data: { lastInboundAt: NOW } });

    const thread = await findThread(db.prisma, t.trainer.id, t.client.id, NOW);

    expect(thread?.options).toEqual([{ channel: "WHATSAPP", unavailable: "WINDOW_CLOSED" }]);
  });

  it("offers only the channels given to this trainer, and says when consent is gone", async () => {
    const t = await setUp(createConsentedPair);
    await db.prisma.channel.create({
      data: { userId: t.user.id, type: "WHATSAPP", address: "+447700900999", verifiedAt: NOW },
    });
    await recordConsent(db.prisma, {
      clientProfileId: t.client.id,
      channelId: t.channel.id,
      action: "REVOKED",
      source: "SETTINGS",
      policyVersion: "test-1",
    });

    const thread = await findThread(db.prisma, t.trainer.id, t.client.id, NOW);

    expect(thread?.options).toEqual([{ channel: "EMAIL", unavailable: "NO_CONSENT" }]);
  });

  it("shows another trainer nothing", async () => {
    const t = await setUp();
    const other = await setUp();
    const reply = await t.received("Private", ago(HOUR));

    expect(await findThread(db.prisma, other.trainer.id, t.client.id, NOW)).toBeNull();
    expect(await listConversations(db.prisma, other.trainer.id)).toEqual([]);
    expect(await countUnread(db.prisma, other.trainer.id)).toBe(0);
    expect(await markRead(db.prisma, other.trainer.id, t.client.id, [reply.id], NOW)).toBe(0);
    expect(await countUnread(db.prisma, t.trainer.id)).toBe(1);
  });

  it("lists unread conversations first, then the most recent", async () => {
    const t = await setUp();
    const addClient = async () => {
      const other = await setUp();
      await db.prisma.clientProfile.update({
        where: { id: other.client.id },
        data: { trainerId: t.trainer.id },
      });
      return other;
    };
    const [unread, quiet] = [await addClient(), await addClient()];
    await addClient();
    await t.received("seen", ago(3 * HOUR), { readAt: NOW });
    await t.sent("Latest\nplan", ago(HOUR));
    await unread.received(null, ago(5 * HOUR));
    await quiet.sent("x".repeat(150), ago(2 * HOUR));

    const list = await listConversations(db.prisma, t.trainer.id);

    expect(list.map((c) => [c.clientProfileId, c.unread, c.preview])).toEqual([
      [unread.client.id, 1, "Sent a file"],
      [t.client.id, 0, "Latest plan"],
      [quiet.client.id, 0, `${"x".repeat(100)}…`],
    ]);
  });

  it("marks only the replies shown, then lets the next one send an email", async () => {
    const t = await setUp();
    const shown = await t.received("One", ago(HOUR));
    const later = await t.received("Two", ago(HOUR / 2));
    await db.prisma.clientProfile.update({
      where: { id: t.client.id },
      data: { notifiedAt: NOW },
    });
    const notifiedAt = async () =>
      (await db.prisma.clientProfile.findUniqueOrThrow({ where: { id: t.client.id } })).notifiedAt;

    expect(await markRead(db.prisma, t.trainer.id, t.client.id, [shown.id], NOW)).toBe(1);
    expect(await countUnread(db.prisma, t.trainer.id)).toBe(1);
    expect(await notifiedAt()).toEqual(NOW);

    await markRead(db.prisma, t.trainer.id, t.client.id, [later.id], NOW);
    expect(await notifiedAt()).toBeNull();
  });
});
