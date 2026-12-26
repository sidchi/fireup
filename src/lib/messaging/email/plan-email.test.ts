import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createConsentedPair } from "@/test/factories";

import { enqueuePlanEmail } from "./plan-email";
import { unsubscribeToken } from "./unsubscribe";

const links = { origin: "https://app.example.com", secret: "test-secret" };
const NOW = new Date("2026-03-01T06:00:00Z");

describe("queueing a plan email", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  const scheduled = async () => {
    const pair = await createConsentedPair(db.prisma);
    const session = await db.prisma.session.create({
      data: {
        title: "Leg day",
        plan: { create: { title: "Plan", clientProfileId: pair.client.id } },
        items: { create: { position: 0, kind: "EXERCISE", title: "Squat" } },
        attachments: {
          create: {
            storageKey: `attachments/${pair.client.id}`,
            fileName: "guide.pdf",
            contentType: "application/pdf",
            sizeBytes: 1,
          },
        },
      },
      include: { attachments: true },
    });
    const occurrence = await db.prisma.occurrence.create({
      data: {
        sessionId: session.id,
        slotDate: "2026-03-02",
        startsAt: new Date("2026-03-02T07:00:00Z"),
      },
    });
    return { ...pair, session, occurrence };
  };

  it("queues the composed email once per date", async () => {
    const { trainer, channel, session, occurrence } = await scheduled();
    const enqueue = () => enqueuePlanEmail(db.prisma, trainer.id, occurrence.id, links, NOW);

    const first = await enqueue();
    await db.prisma.session.update({ where: { id: session.id }, data: { title: "Edited" } });
    const second = await enqueue();

    expect([first.outcome, second.outcome]).toEqual(["queued", "duplicate"]);
    if (first.outcome !== "queued") return;
    const { body, html, subject, idempotencyKey } = first.message;
    expect(idempotencyKey).toBe(`occurrence:${occurrence.id}:EMAIL`);
    expect(subject).toContain("Leg day");
    expect(html).toContain("Squat");
    expect(body).toContain(
      `https://app.example.com/unsubscribe/${unsubscribeToken(links.secret, channel.id)}`,
    );
    expect(body).toContain(
      `/signin?callbackUrl=%2Fapi%2Fattachments%2F${session.attachments[0]!.id}`,
    );
  });

  it("finds nothing for another trainer", async () => {
    const { occurrence } = await scheduled();
    const stranger = await createConsentedPair(db.prisma);

    const result = await enqueuePlanEmail(db.prisma, stranger.trainer.id, occurrence.id, links);

    expect(result).toEqual({ outcome: "not-found" });
  });

  it("queues nothing for a skipped date", async () => {
    const { trainer, occurrence } = await scheduled();
    await db.prisma.occurrence.update({
      where: { id: occurrence.id },
      data: { status: "SKIPPED" },
    });

    const result = await enqueuePlanEmail(db.prisma, trainer.id, occurrence.id, links);

    expect(result).toEqual({ outcome: "not-scheduled" });
  });

  it("needs an email address and consent", async () => {
    const without = await scheduled();
    await db.prisma.channel.delete({ where: { id: without.channel.id } });
    const bounced = await scheduled();
    await db.prisma.channel.update({
      where: { id: bounced.channel.id },
      data: { bouncedAt: NOW },
    });
    const run = ({ trainer, occurrence }: typeof without) =>
      enqueuePlanEmail(db.prisma, trainer.id, occurrence.id, links);

    expect(await run(without)).toEqual({ outcome: "no-email-channel" });
    expect(await run(bounced)).toEqual({ outcome: "blocked", reason: "BOUNCED" });
  });
});
