import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { findThread, listConversations } from "@/lib/inbox/conversations";
import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createPair } from "@/test/factories";

import { MAX_NOTE_CHARS, NOTE_LIMIT, sendNote, type NoteInput } from "./note";

let db: TestDatabase;
beforeAll(async () => {
  db = await createTestDatabase();
});
afterAll(() => db.dispose());

const note = (clientProfileId: string, overrides: Partial<NoteInput> = {}): NoteInput => ({
  clientProfileId,
  sessionId: null,
  text: "Knee felt fine today",
  nonce: randomUUID(),
  ...overrides,
});

async function addSession(clientProfileId: string) {
  const plan = await db.prisma.plan.create({ data: { clientProfileId, title: "Plan" } });
  return db.prisma.session.create({ data: { planId: plan.id, title: "Leg day" } });
}

const stored = (clientProfileId: string) => db.prisma.reply.count({ where: { clientProfileId } });

describe("sendNote", () => {
  it("reaches the trainer's inbox as an unread message with no channel", async () => {
    const { user, client, trainer } = await createPair(db.prisma);
    const session = await addSession(client.id);

    const result = await sendNote(db.prisma, user.id, note(client.id, { sessionId: session.id }));

    expect(result).toEqual({ outcome: "sent", clientProfileId: client.id });
    const thread = await findThread(db.prisma, trainer.id, client.id);
    expect(thread?.entries).toMatchObject([
      {
        from: "client",
        channel: null,
        unread: true,
        body: "Knee felt fine today",
        sessionTitle: "Leg day",
      },
    ]);
    expect(await listConversations(db.prisma, trainer.id)).toMatchObject([{ unread: 1 }]);
  });

  it("stores a double submit once, and refuses new words under the same nonce", async () => {
    const { user, client } = await createPair(db.prisma);
    const first = note(client.id);

    await sendNote(db.prisma, user.id, first);
    expect((await sendNote(db.prisma, user.id, first)).outcome).toBe("sent");
    expect(await sendNote(db.prisma, user.id, { ...first, text: "Something else" })).toEqual({
      outcome: "rejected",
      reason: "invalid",
    });
    expect(await stored(client.id)).toBe(1);
  });

  it("counts a line break once, as the form does", async () => {
    const { user, client } = await createPair(db.prisma);
    const text = `${"a".repeat(MAX_NOTE_CHARS - 2)}\r\nb`;

    expect((await sendNote(db.prisma, user.id, note(client.id, { text }))).outcome).toBe("sent");
  });

  it.each([
    ["empty", { text: "  \n " }],
    ["too-long", { text: "a".repeat(MAX_NOTE_CHARS + 1) }],
    ["invalid", { nonce: "not-a-uuid" }],
  ] as const)("rejects a message that is %s", async (reason, overrides) => {
    const { user, client } = await createPair(db.prisma);

    expect(await sendNote(db.prisma, user.id, note(client.id, overrides))).toEqual({
      outcome: "rejected",
      reason,
    });
    expect(await stored(client.id)).toBe(0);
  });

  it("will not write into someone else's relationship or about their session", async () => {
    const mine = await createPair(db.prisma);
    const other = await createPair(db.prisma);
    const theirSession = await addSession(other.client.id);
    const notFound = { outcome: "rejected", reason: "not-found" };

    expect(await sendNote(db.prisma, mine.user.id, note(other.client.id))).toEqual(notFound);
    expect(
      await sendNote(db.prisma, mine.user.id, note(mine.client.id, { sessionId: theirSession.id })),
    ).toEqual(notFound);
    expect(await db.prisma.reply.count({ where: { userId: mine.user.id } })).toBe(0);
  });

  it("stops at the daily limit", async () => {
    const { user, client } = await createPair(db.prisma);
    const now = new Date("2026-01-05T12:00:00Z");
    for (let i = 0; i < NOTE_LIMIT.limit; i++) {
      await sendNote(db.prisma, user.id, note(client.id), now);
    }

    expect(await sendNote(db.prisma, user.id, note(client.id), now)).toEqual({
      outcome: "rejected",
      reason: "limit",
    });
  });
});
