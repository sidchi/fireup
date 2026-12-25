/** Guarantees the database itself enforces, whatever the application code does. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createPair } from "@/test/factories";

describe("schema constraints", () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  it("never files a message or reply under another person's channel", async () => {
    const mine = await createPair(db.prisma);
    const theirs = await createPair(db.prisma);
    const crossed = {
      clientProfileId: mine.client.id,
      channelId: theirs.channel.id,
      body: "Plan",
    };
    for (const userId of [mine.user.id, theirs.user.id]) {
      await expect(
        db.prisma.message.create({ data: { ...crossed, userId, idempotencyKey: userId } }),
      ).rejects.toThrow(/foreign key/i);
      await expect(
        db.prisma.reply.create({ data: { ...crossed, userId, providerMessageId: userId } }),
      ).rejects.toThrow(/foreign key/i);
    }
  });

  it("rejects a second message with the same idempotency key", async () => {
    const { client, channel, user } = await createPair(db.prisma);
    const data = {
      clientProfileId: client.id,
      channelId: channel.id,
      userId: user.id,
      idempotencyKey: `once-${client.id}`,
      body: "Plan",
    };
    await db.prisma.message.create({ data });
    await expect(db.prisma.message.create({ data })).rejects.toMatchObject({ code: "P2002" });
  });

  it("gives an address to one person only", async () => {
    const first = await createPair(db.prisma);
    const second = await createPair(db.prisma);
    const whatsapp = { type: "WHATSAPP" as const, address: "+447700900999" };
    await db.prisma.channel.create({ data: { userId: first.user.id, ...whatsapp } });
    await expect(
      db.prisma.channel.create({ data: { userId: second.user.id, ...whatsapp } }),
    ).rejects.toMatchObject({ code: "P2002" });
  });

  async function withHistory() {
    const pair = await createPair(db.prisma);
    const { client, channel, user } = pair;
    const plan = await db.prisma.plan.create({
      data: {
        clientProfileId: client.id,
        title: "Plan",
        sessions: {
          create: {
            title: "Session",
            occurrences: {
              create: { slotDate: "2026-03-01", startsAt: new Date("2026-03-01T06:00:00Z") },
            },
            items: { create: { position: 0, kind: "NOTE", title: "Warm up" } },
          },
        },
      },
      include: { sessions: true },
    });
    const sessionId = plan.sessions[0]!.id;
    const owner = { clientProfileId: client.id, channelId: channel.id, userId: user.id };
    const message = await db.prisma.message.create({
      data: { ...owner, sessionId, idempotencyKey: `m-${client.id}`, body: "Plan" },
    });
    await db.prisma.reply.create({
      data: {
        ...owner,
        sessionId,
        inReplyToId: message.id,
        providerMessageId: `r-${client.id}`,
        body: "Done",
      },
    });
    await db.prisma.consentEvent.create({
      data: { ...owner, action: "GRANTED", source: "SETTINGS", policyVersion: "test-1" },
    });
    return { ...pair, sessionId, message };
  }

  async function remaining(clientProfileId: string, sessionId: string) {
    return {
      plans: await db.prisma.plan.count({ where: { clientProfileId } }),
      items: await db.prisma.sessionItem.count({ where: { sessionId } }),
      dates: await db.prisma.occurrence.count({ where: { sessionId } }),
      messages: await db.prisma.message.count({ where: { clientProfileId } }),
      replies: await db.prisma.reply.count({ where: { clientProfileId } }),
      consent: await db.prisma.consentEvent.count({ where: { clientProfileId } }),
    };
  }
  const nothing = { plans: 0, items: 0, dates: 0, messages: 0, replies: 0, consent: 0 };

  it("erases everything of a client's when their account is deleted", async () => {
    const { user, client, sessionId } = await withHistory();
    await db.prisma.user.delete({ where: { id: user.id } });
    expect(await remaining(client.id, sessionId)).toEqual(nothing);
    expect(await db.prisma.channel.count({ where: { userId: user.id } })).toBe(0);
  });

  it("erases a trainer's client data but keeps the client's own account", async () => {
    const { trainer, user, client, sessionId } = await withHistory();
    await db.prisma.user.delete({ where: { id: trainer.userId } });
    expect(await remaining(client.id, sessionId)).toEqual(nothing);
    expect(await db.prisma.channel.count({ where: { userId: user.id } })).toBe(1);
  });

  it("keeps the conversation when a session is deleted", async () => {
    const { sessionId, message } = await withHistory();
    await db.prisma.session.delete({ where: { id: sessionId } });
    expect(await db.prisma.message.findUniqueOrThrow({ where: { id: message.id } })).toMatchObject({
      sessionId: null,
    });
  });
});
