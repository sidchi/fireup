import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createConsentedPair } from "@/test/factories";

import { serveExport } from "./export-http";
import { exportAccount } from "./export";
import { EXPORT_LIMIT } from "./policy";

const NOW = new Date("2026-12-27T12:00:00Z");

describe("account export", () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  async function seeded() {
    const pair = await createConsentedPair(db.prisma);
    const { client, channel, user, trainer } = pair;
    await db.prisma.clientProfile.update({ where: { id: client.id }, data: { notes: "Knee" } });
    const plan = await db.prisma.plan.create({
      data: { clientProfileId: client.id, title: "January" },
    });
    const session = await db.prisma.session.create({
      data: {
        planId: plan.id,
        title: "Legs",
        occurrences: { create: { slotDate: "2026-12-27", startsAt: NOW } },
        attachments: {
          create: {
            storageKey: `attachments/secret-${user.id}`,
            fileName: "legs.pdf",
            contentType: "application/pdf",
            sizeBytes: 10,
          },
        },
      },
    });
    await db.prisma.session.create({ data: { planId: plan.id, title: "Unsent draft" } });
    await db.prisma.reply.create({
      data: {
        clientProfileId: client.id,
        channelId: channel.id,
        userId: user.id,
        providerMessageId: `wamid-${user.id}`,
        body: "Done!",
        mediaKey: `replies/secret-${user.id}`,
      },
    });
    await db.prisma.measurement.create({
      data: {
        clientProfileId: client.id,
        metric: "WEIGHT",
        date: "2026-12-27",
        valueTenths: 701,
        recordedBy: "CLIENT",
      },
    });
    await db.prisma.invite.create({
      data: {
        trainerId: trainer.id,
        tokenHash: `secret-token-${user.id}`,
        email: channel.address,
        expiresAt: NOW,
      },
    });
    return { ...pair, session };
  }

  it("gives a client their records, with file links in place of storage keys", async () => {
    const { user, trainer } = await seeded();
    const data = (await exportAccount(db.prisma, user.id, NOW))!;
    const [relationship] = data.asClient;

    expect(data.asTrainer).toBeNull();
    expect(relationship).toMatchObject({
      trainer: trainer.businessName,
      notes: "Knee",
      measurements: [{ metric: "WEIGHT", valueTenths: 701 }],
      replies: [{ body: "Done!", download: expect.stringMatching(/^\/api\/replies\/.+\/media$/) }],
      consentEvents: [{ action: "GRANTED", channel: { type: "EMAIL" } }],
    });
    // Drafts are unsent work; only scheduled sessions are the client's to see.
    expect(relationship!.plans[0]!.sessions.map((s) => s.title)).toEqual(["Legs"]);
    expect(relationship!.plans[0]!.sessions[0]!.attachments[0]!.download).toMatch(
      /^\/api\/attachments\//,
    );
    expect(JSON.stringify(data)).not.toMatch(/secret|wamid/);
  });

  it("gives a trainer their work, drafts included, and nobody else's", async () => {
    const { trainer } = await seeded();
    const other = await seeded();
    const data = (await exportAccount(db.prisma, trainer.userId, NOW))!;

    expect(data.asClient).toEqual([]);
    expect(data.asTrainer!.clients).toHaveLength(1);
    expect(data.asTrainer!.clients[0]!.plans[0]!.sessions).toHaveLength(2);
    expect(data.asTrainer!.invites).toHaveLength(1);
    const text = JSON.stringify(data);
    expect(text).not.toContain(other.channel.address);
    expect(text).not.toMatch(/secret|wamid/);
  });

  it("downloads as a file, records each one, and limits how often", async () => {
    const { user } = await createConsentedPair(db.prisma);
    const get = () => serveExport(db.prisma, { id: user.id, role: "CLIENT" }, NOW);

    const response = await get();
    expect(response.headers.get("content-disposition")).toContain("fireup-export-2026-12-27.json");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toMatchObject({
      account: { role: "CLIENT" },
      history: [{ action: "DATA_EXPORTED", byYou: true }],
    });
    for (let n = 1; n < EXPORT_LIMIT.limit; n += 1) await get();
    expect((await get()).status).toBe(429);
    expect(await db.prisma.auditEvent.count({ where: { targetUserId: user.id } })).toBe(
      EXPORT_LIMIT.limit,
    );
  });

  it("is null for an account that does not exist", async () => {
    expect(await exportAccount(db.prisma, "nobody")).toBeNull();
  });
});
