import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createBillingSimulator } from "@/lib/billing/simulator";
import type { BillingProvider } from "@/lib/billing/provider";
import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createMemoryFileStore } from "@/test/file-store";
import { createConsentedPair } from "@/test/factories";

import { deleteAccount } from "./delete";

const NOW = new Date("2026-12-27T12:00:00Z");

describe("deleteAccount", () => {
  let db: TestDatabase;
  let files: ReturnType<typeof createMemoryFileStore>;

  const billingDir = mkdtempSync(path.join(tmpdir(), "fireup-privacy-"));

  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(async () => {
    rmSync(billingDir, { recursive: true, force: true });
    await db.dispose();
  });
  beforeEach(() => {
    files = createMemoryFileStore();
  });

  const run = (userId: string, actorId = userId, billing: BillingProvider | null = null) =>
    deleteAccount(db.prisma, { files, billing }, { actorId, userId }, NOW);

  const count = (id: string) => db.prisma.user.count({ where: { id } });

  /** A relationship with a plan file, a reply with a file, and library content in use. */
  async function withHistory() {
    const pair = await createConsentedPair(db.prisma);
    const { trainer, client, channel, user } = pair;
    const tag = user.id;
    const attachmentKey = `attachments/${tag}`;
    const mediaKey = `replies/${tag}`;
    await db.prisma.plan.create({
      data: {
        clientProfileId: client.id,
        title: "Plan",
        sessions: {
          create: {
            title: "Legs",
            attachments: {
              create: {
                storageKey: attachmentKey,
                fileName: "a.pdf",
                contentType: "application/pdf",
                sizeBytes: 1,
              },
            },
          },
        },
      },
    });
    await db.prisma.reply.create({
      data: {
        clientProfileId: client.id,
        channelId: channel.id,
        userId: user.id,
        providerMessageId: `reply-${tag}`,
        mediaKey,
      },
    });
    // A template using a library entry, whose foreign key does not cascade.
    const exercise = await db.prisma.exercise.create({
      data: { trainerId: trainer.id, name: "Squat" },
    });
    const template = await db.prisma.template.create({
      data: { trainerId: trainer.id, name: "Base" },
    });
    await db.prisma.templateItem.create({
      data: {
        templateId: template.id,
        trainerId: trainer.id,
        position: 0,
        kind: "EXERCISE",
        exerciseId: exercise.id,
      },
    });
    await files.put(attachmentKey, new Uint8Array([1]), "application/pdf");
    await files.put(mediaKey, new Uint8Array([1]), "image/png");
    return pair;
  }

  it("erases a client, their files and the invites that hold their address", async () => {
    const { user, client, trainer, channel } = await withHistory();
    await db.prisma.invite.create({
      data: {
        trainerId: trainer.id,
        tokenHash: `repeat-${user.id}`,
        email: channel.address,
        expiresAt: NOW,
      },
    });

    expect(await run(user.id)).toBe("deleted");

    expect(await count(user.id)).toBe(0);
    expect(await db.prisma.clientProfile.count({ where: { id: client.id } })).toBe(0);
    expect(await db.prisma.consentEvent.count({ where: { userId: user.id } })).toBe(0);
    expect(await db.prisma.reply.count({ where: { userId: user.id } })).toBe(0);
    expect(await db.prisma.invite.count({ where: { email: channel.address } })).toBe(0);
    expect(files.files.size).toBe(0);
    // The trainer keeps their own account and library.
    expect(await count(trainer.userId)).toBe(1);
    expect(await db.prisma.exercise.count({ where: { trainerId: trainer.id } })).toBe(1);
  });

  it("erases a trainer with their clients' data, and clients left with nobody", async () => {
    const mine = await withHistory();
    const shared = await createConsentedPair(db.prisma);
    const other = await createConsentedPair(db.prisma);
    // `shared` also sees the trainer being deleted.
    await db.prisma.clientProfile.create({
      data: { trainerId: mine.trainer.id, userId: shared.user.id },
    });

    expect(await run(mine.trainer.userId)).toBe("deleted");

    expect(await count(mine.trainer.userId)).toBe(0);
    expect(await count(mine.user.id)).toBe(0);
    expect(await count(shared.user.id)).toBe(1);
    expect(await count(other.user.id)).toBe(1);
    expect(await db.prisma.exercise.count({ where: { trainerId: mine.trainer.id } })).toBe(0);
    expect(files.files.size).toBe(0);
  });

  it("keeps a suspended client account, so deleting a trainer does not lift it", async () => {
    const { user, trainer } = await createConsentedPair(db.prisma);
    await db.prisma.user.update({ where: { id: user.id }, data: { suspendedAt: NOW } });
    expect(await run(trainer.userId)).toBe("deleted");
    expect(await count(user.id)).toBe(1);
  });

  it("records who deleted what, without a name or address", async () => {
    const { user } = await createConsentedPair(db.prisma);
    await run(user.id);
    const [event] = await db.prisma.auditEvent.findMany({ where: { targetUserId: user.id } });
    expect(event).toMatchObject({ actorId: user.id, action: "ACCOUNT_DELETED", detail: "CLIENT" });
    expect(await run(user.id)).toBe("not-found");
  });

  async function admin() {
    const { id } = await db.prisma.user.create({ data: { name: "Admin", role: "ADMIN" } });
    return id;
  }

  it("lets an admin erase others, but not another admin, and nobody else at all", async () => {
    const actor = await admin();
    const peer = await admin();
    const { user, trainer } = await createConsentedPair(db.prisma);
    expect(await run(user.id, trainer.userId)).toBe("not-allowed");
    expect(await run(peer, actor)).toBe("not-allowed");
    expect(await run(user.id, actor)).toBe("deleted");
    await db.prisma.user.deleteMany({ where: { role: "ADMIN" } });
  });

  it("does not delete the last admin", async () => {
    const only = await admin();
    expect(await run(only)).toBe("last-admin");
    await admin();
    expect(await run(only)).toBe("deleted");
  });

  async function subscriber() {
    const { trainer } = await createConsentedPair(db.prisma);
    const billing = createBillingSimulator(billingDir);
    const customerId = await billing.provider.createCustomer({
      trainerId: trainer.id,
      email: null,
      idempotencyKey: trainer.id,
    });
    await db.prisma.billingAccount.create({ data: { trainerId: trainer.id, customerId } });
    return { trainer, customerId, billing };
  }

  it("refuses while a subscription renews, and allows it once cancelled", async () => {
    const { trainer, customerId, billing } = await subscriber();
    await billing.act(customerId, "pay");
    // Our copy knows nothing yet: the provider is what is asked.
    expect(await run(trainer.userId, trainer.userId, billing.provider)).toBe("subscription-active");
    expect(await run(trainer.userId)).toBe("subscription-active");
    await billing.act(customerId, "cancel");
    expect(await run(trainer.userId, trainer.userId, billing.provider)).toBe("deleted");
  });

  it("refuses when the provider cannot be asked", async () => {
    const { trainer, billing } = await subscriber();
    const down: BillingProvider = {
      ...billing.provider,
      listSubscriptions: () => Promise.reject(new Error("offline")),
    };
    expect(await run(trainer.userId, trainer.userId, down)).toBe("billing-unavailable");
    expect(await count(trainer.userId)).toBe(1);
  });
});
