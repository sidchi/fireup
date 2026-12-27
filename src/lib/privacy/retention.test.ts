import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createMemoryFileStore } from "@/test/file-store";
import { createConsentedPair } from "@/test/factories";

import { RETENTION_DAYS } from "./policy";
import { purgeExpired } from "./retention";

const NOW = new Date("2028-01-01T00:00:00Z");
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000);

describe("the retention purge", () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  it("removes what is past its age, with its files, and nothing else", async () => {
    const { prisma } = db;
    const { trainer, client, channel, user } = await createConsentedPair(prisma);
    const files = createMemoryFileStore();
    const old = daysAgo(RETENTION_DAYS.conversations + 1);
    const recent = daysAgo(RETENTION_DAYS.conversations - 1);
    const base = { clientProfileId: client.id, channelId: channel.id, userId: user.id };

    for (const [name, when] of [
      ["old", old],
      ["recent", recent],
    ] as const) {
      await prisma.message.create({
        data: { ...base, idempotencyKey: name, body: name, status: "SENT", createdAt: when },
      });
      await files.put(`replies/${name}`, new Uint8Array([1]), "image/png");
      await prisma.reply.create({
        data: { ...base, providerMessageId: name, mediaKey: `replies/${name}`, receivedAt: when },
      });
    }
    await prisma.message.create({
      data: { ...base, idempotencyKey: "queued", body: "queued", createdAt: old },
    });
    const lapsed = daysAgo(RETENTION_DAYS.unusedInvites + 1);
    const invite = (tokenHash: string, data: object) =>
      prisma.invite.create({
        data: { trainerId: trainer.id, tokenHash, expiresAt: daysAgo(1), ...data },
      });
    await invite("expired-long-ago", { expiresAt: lapsed });
    await invite("revoked-long-ago", { revokedAt: lapsed });
    await invite("accepted-long-ago", { expiresAt: lapsed, acceptedAt: lapsed });
    await invite("expired-yesterday", {});
    await prisma.verificationToken.create({
      data: { identifier: "a@example.com", token: "t", expires: daysAgo(1) },
    });
    for (const days of [RETENTION_DAYS.auditEvents + 1, 10]) {
      await prisma.auditEvent.create({
        data: {
          actorId: "a",
          targetUserId: "b",
          action: "DATA_EXPORTED",
          createdAt: daysAgo(days),
        },
      });
    }

    expect(await purgeExpired(prisma, files, NOW)).toEqual({
      invites: 2,
      signInLinks: 1,
      messages: 1,
      replies: 1,
      auditEvents: 1,
    });
    expect((await prisma.message.findMany()).map((m) => m.body).sort()).toEqual([
      "queued",
      "recent",
    ]);
    expect([...files.files.keys()]).toEqual(["replies/recent"]);
    expect((await prisma.invite.findMany()).map((i) => i.tokenHash).sort()).toEqual([
      "accepted-long-ago",
      "expired-yesterday",
    ]);
  });

  it("takes a bounded batch each time", async () => {
    for (let n = 0; n < 3; n += 1) {
      await db.prisma.auditEvent.create({
        data: { actorId: "a", targetUserId: "c", action: "DATA_EXPORTED", createdAt: daysAgo(900) },
      });
    }
    const files = createMemoryFileStore();
    expect((await purgeExpired(db.prisma, files, NOW, 2)).auditEvents).toBe(2);
    expect((await purgeExpired(db.prisma, files, NOW, 2)).auditEvents).toBe(1);
  });
});
