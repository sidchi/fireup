import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { FileStore } from "@/lib/files/store";
import { addTemplateItem, createTemplate } from "@/lib/library/templates";
import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createPair } from "@/test/factories";
import { createMemoryFileStore } from "@/test/file-store";

import { addAttachment } from "./attachments";
import { PLAN_LIMITS } from "./limits";
import {
  addSessionItem,
  createPlan,
  createSession,
  deletePlan,
  deleteSession,
  findClientWithPlans,
  findPlan,
  findSession,
  moveSessionItem,
  removeSessionItem,
} from "./plans";

let db: TestDatabase;
beforeAll(async () => {
  db = await createTestDatabase();
});
afterAll(() => db.dispose());

const PDF = new TextEncoder().encode("%PDF-1.7 synthetic");

async function setUp() {
  const { trainer, client } = await createPair(db.prisma);
  const trainerId = trainer.id;
  const exercise = await db.prisma.exercise.create({
    data: {
      trainerId,
      name: "Goblet squat",
      sets: 3,
      reps: "10",
      notes: "Slow down",
      videoId: "abcdefghijk",
    },
  });
  const food = await db.prisma.food.create({
    data: { trainerId, name: "Poha", serving: "1 bowl", calories: 250 },
  });
  const plan = await createPlan(db.prisma, trainerId, client.id, { title: "Base", notes: null });
  if (!plan.ok) throw new Error(plan.reason);
  return { trainerId, clientId: client.id, exercise, food, planId: plan.id };
}

async function newSession(trainerId: string, planId: string, templateId: string | null = null) {
  const result = await createSession(db.prisma, trainerId, planId, {
    title: `Day ${randomUUID().slice(0, 4)}`,
    templateId,
  });
  if (!result.ok) throw new Error(result.reason);
  return result.id;
}

const titles = async (trainerId: string, sessionId: string) =>
  (await findSession(db.prisma, trainerId, sessionId))!.items.map((item) => item.title);

describe("composing a session", () => {
  it("starts unscheduled, with copies of a template's entries", async () => {
    const { trainerId, planId, exercise, food } = await setUp();
    const templateId = (await createTemplate(db.prisma, trainerId, "Day A"))!;
    for (const item of [
      { kind: "EXERCISE" as const, exerciseId: exercise.id, details: "Light weight" },
      { kind: "FOOD" as const, foodId: food.id, details: null },
      { kind: "NOTE" as const, note: "Drink water" },
    ]) {
      await addTemplateItem(db.prisma, trainerId, templateId, item);
    }
    const sessionId = await newSession(trainerId, planId, templateId);

    // The copy does not follow the library.
    await db.prisma.exercise.update({ where: { id: exercise.id }, data: { name: "Renamed" } });

    const session = await findSession(db.prisma, trainerId, sessionId);
    expect(await db.prisma.occurrence.count({ where: { sessionId } })).toBe(0);
    expect(session!.items).toMatchObject([
      {
        position: 0,
        title: "Goblet squat",
        details: "3 × 10\nLight weight\nSlow down",
        videoUrl: "https://www.youtube.com/watch?v=abcdefghijk",
      },
      { position: 1, title: "Poha", details: "1 bowl · 250 kcal", videoUrl: null },
      { position: 2, title: "Drink water", details: null },
    ]);
  });

  it("adds, reorders and removes items", async () => {
    const { trainerId, planId, exercise, food } = await setUp();
    const sessionId = await newSession(trainerId, planId);
    await addSessionItem(db.prisma, trainerId, sessionId, {
      kind: "EXERCISE",
      exerciseId: exercise.id,
      details: null,
    });
    await addSessionItem(db.prisma, trainerId, sessionId, {
      kind: "FOOD",
      foodId: food.id,
      details: null,
    });
    const [first, second] = (await findSession(db.prisma, trainerId, sessionId))!.items;

    await moveSessionItem(db.prisma, trainerId, second!.id, "up");
    expect(await titles(trainerId, sessionId)).toEqual(["Poha", "Goblet squat"]);
    await moveSessionItem(db.prisma, trainerId, second!.id, "up");
    expect(await titles(trainerId, sessionId)).toEqual(["Poha", "Goblet squat"]);
    await moveSessionItem(db.prisma, trainerId, second!.id, "down");
    expect(await titles(trainerId, sessionId)).toEqual(["Goblet squat", "Poha"]);
    await removeSessionItem(db.prisma, trainerId, first!.id);
    expect(await titles(trainerId, sessionId)).toEqual(["Poha"]);
  });

  it("stops at the item, session and plan limits", async () => {
    const { trainerId, clientId, planId } = await setUp();
    const sessionId = await newSession(trainerId, planId);
    await db.prisma.sessionItem.createMany({
      data: Array.from({ length: PLAN_LIMITS.itemsPerSession }, (_, position) => ({
        sessionId,
        position,
        kind: "NOTE" as const,
        title: "n",
      })),
    });
    const note = { kind: "NOTE" as const, note: "one more" };
    expect(await addSessionItem(db.prisma, trainerId, sessionId, note)).toBe("limit");

    await db.prisma.session.createMany({
      data: Array.from({ length: PLAN_LIMITS.sessionsPerPlan }, () => ({ planId, title: "s" })),
    });
    expect(
      await createSession(db.prisma, trainerId, planId, { title: "x", templateId: null }),
    ).toEqual({ ok: false, reason: "limit" });

    await db.prisma.plan.createMany({
      data: Array.from({ length: PLAN_LIMITS.plansPerClient }, () => ({
        clientProfileId: clientId,
        title: "p",
      })),
    });
    expect(await createPlan(db.prisma, trainerId, clientId, { title: "x", notes: null })).toEqual({
      ok: false,
      reason: "limit",
    });
  });
});

describe("another trainer", () => {
  it("can neither see nor change anything, nor borrow their entries", async () => {
    const mine = await setUp();
    const theirs = await setUp();
    const sessionId = await newSession(mine.trainerId, mine.planId);
    await addSessionItem(db.prisma, mine.trainerId, sessionId, { kind: "NOTE", note: "Mine" });
    const itemId = (await findSession(db.prisma, mine.trainerId, sessionId))!.items[0]!.id;
    const intruder = theirs.trainerId;
    const store = createMemoryFileStore();
    const notFound = { ok: false, reason: "not-found" };

    expect(await findClientWithPlans(db.prisma, intruder, mine.clientId)).toBeNull();
    expect(await findPlan(db.prisma, intruder, mine.planId)).toBeNull();
    expect(await findSession(db.prisma, intruder, sessionId)).toBeNull();
    expect(
      await createPlan(db.prisma, intruder, mine.clientId, { title: "x", notes: null }),
    ).toEqual(notFound);
    expect(
      await createSession(db.prisma, intruder, mine.planId, { title: "x", templateId: null }),
    ).toEqual(notFound);
    expect(await addSessionItem(db.prisma, intruder, sessionId, { kind: "NOTE", note: "x" })).toBe(
      "not-found",
    );
    await removeSessionItem(db.prisma, intruder, itemId);
    expect(await deleteSession(db.prisma, store, intruder, sessionId)).toBeNull();
    expect(await deletePlan(db.prisma, store, intruder, mine.planId)).toBeNull();
    expect(await titles(mine.trainerId, sessionId)).toEqual(["Mine"]);

    // Their own session, with my library entry and template.
    const own = await newSession(intruder, theirs.planId);
    expect(
      await addSessionItem(db.prisma, intruder, own, {
        kind: "EXERCISE",
        exerciseId: mine.exercise.id,
        details: null,
      }),
    ).toBe("not-found");
    const templateId = (await createTemplate(db.prisma, mine.trainerId, "Private"))!;
    expect(
      await createSession(db.prisma, intruder, theirs.planId, { title: "x", templateId }),
    ).toEqual(notFound);
  });
});

describe("deleting", () => {
  it("removes a session's or plan's stored files with it", async () => {
    const { trainerId, clientId, planId } = await setUp();
    const store = createMemoryFileStore();
    const attach = (sessionId: string) =>
      addAttachment(db.prisma, store, trainerId, sessionId, { name: "a.pdf", bytes: PDF });
    const first = await newSession(trainerId, planId);
    const second = await newSession(trainerId, planId);
    await attach(first);
    await attach(second);

    expect(await deleteSession(db.prisma, store, trainerId, first)).toBe(planId);
    expect(store.files.size).toBe(1);
    expect(await deletePlan(db.prisma, store, trainerId, planId)).toBe(clientId);
    expect(store.files.size).toBe(0);
    expect(await db.prisma.session.count({ where: { planId } })).toBe(0);
  });

  it("still deletes the rows if the store is down", async () => {
    const { trainerId, planId } = await setUp();
    const store: FileStore = createMemoryFileStore();
    const sessionId = await newSession(trainerId, planId);
    await addAttachment(db.prisma, store, trainerId, sessionId, { name: "a.pdf", bytes: PDF });
    store.delete = async () => {
      throw new Error("down");
    };
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await deleteSession(db.prisma, store, trainerId, sessionId)).toBe(planId);
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });
});
