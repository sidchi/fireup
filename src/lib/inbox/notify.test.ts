import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { Email } from "@/lib/mail/mailer";
import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createWhatsAppPair } from "@/test/factories";

import { notifyTrainers, RENOTIFY_MS, setReplyEmails } from "./notify";

const NOW = new Date("2026-03-02T06:00:00Z");

describe("notifyTrainers", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  async function setUp() {
    const pair = await createWhatsAppPair(db.prisma);
    const outbox: Email[] = [];
    const mailer = { send: async (email: Email) => void outbox.push(email) };
    const write = () =>
      db.prisma.reply.create({
        data: {
          clientProfileId: pair.client.id,
          channelId: pair.channel.id,
          userId: pair.user.id,
          providerMessageId: `wamid.n.${randomUUID()}`,
          body: "My knee hurts",
        },
      });
    const notify = (now = NOW, via = mailer) =>
      notifyTrainers(db.prisma, [pair.client.id], {
        mailer: via,
        origin: "https://fireup.example",
        now,
      });
    return { ...pair, outbox, write, notify };
  }

  it("emails the trainer a link, naming nobody and quoting nothing", async () => {
    const t = await setUp();
    await t.write();

    expect(await t.notify()).toBe(1);

    const [email] = t.outbox;
    expect(email?.text).toContain(`https://fireup.example/trainer/inbox/${t.client.id}`);
    const everything = `${email?.subject}${email?.text}${email?.html}`;
    expect(everything).not.toContain("knee");
    expect(everything).not.toContain(t.user.name + " ");
  });

  it("sends one email for a burst, and another only after a day unread", async () => {
    const t = await setUp();
    await t.write();

    await Promise.all([t.notify(), t.notify()]);
    await t.notify(new Date(NOW.getTime() + RENOTIFY_MS - 1));
    expect(t.outbox).toHaveLength(1);

    await t.notify(new Date(NOW.getTime() + RENOTIFY_MS));
    expect(t.outbox).toHaveLength(2);
  });

  it("sends nothing when there is nothing unread, or when turned off", async () => {
    const t = await setUp();
    expect(await t.notify()).toBe(0);

    await t.write();
    await setReplyEmails(db.prisma, t.trainer.id, false);
    expect(await t.notify()).toBe(0);
    expect(t.outbox).toEqual([]);
  });

  it("tries again after a failed send", async () => {
    const t = await setUp();
    await t.write();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = { send: () => Promise.reject(new Error("secret detail")) };

    expect(await t.notify(NOW, broken)).toBe(0);
    expect(log.mock.calls.join()).not.toContain("secret detail");
    log.mockRestore();

    expect(await t.notify()).toBe(1);
  });
});
