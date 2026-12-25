import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createPair } from "@/test/factories";

import {
  deleteExercise,
  deleteFood,
  findExercise,
  findFood,
  listExercises,
  saveExercise,
  saveFood,
} from "./entries";
import type { ExerciseInput, FoodInput } from "./forms";
import { LIBRARY_LIMITS } from "./limits";
import {
  addTemplateItem,
  createTemplate,
  deleteTemplate,
  findTemplate,
  moveTemplateItem,
  removeTemplateItem,
  renameTemplate,
} from "./templates";
import { simulatedLookup, type VideoLookup } from "./video-lookup";

const exercise = (changes: Partial<ExerciseInput> = {}): ExerciseInput => ({
  name: "Goblet squat",
  sets: 3,
  reps: "10",
  notes: null,
  videoId: null,
  ...changes,
});

const food: FoodInput = {
  name: "Poha",
  serving: "1 bowl",
  calories: 250,
  proteinG: 5.5,
  carbsG: null,
  fatG: null,
  notes: null,
};

let db: TestDatabase;
beforeAll(async () => {
  db = await createTestDatabase();
});
afterAll(() => db.dispose());

const newTrainer = async () => (await createPair(db.prisma)).trainer.id;

async function save(trainerId: string, input = exercise(), id?: string) {
  const result = await saveExercise(db.prisma, simulatedLookup, trainerId, input, id);
  if (!result.ok) throw new Error(result.reason);
  return result.id;
}

describe("exercises", () => {
  it("stores what YouTube says and asks again only when the video changes", async () => {
    const trainerId = await newTrainer();
    const lookup = vi.fn<VideoLookup>(simulatedLookup);
    const video = exercise({ videoId: "aaaaaaaaaaa" });
    const created = await saveExercise(db.prisma, lookup, trainerId, video);
    const id = created.ok ? created.id : "";

    await saveExercise(db.prisma, lookup, trainerId, { ...video, name: "Squat" }, id);
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(await findExercise(db.prisma, trainerId, id)).toMatchObject({
      name: "Squat",
      videoTitle: "Demo video aaaaaaaaaaa",
    });

    await saveExercise(db.prisma, lookup, trainerId, exercise(), id);
    expect(await findExercise(db.prisma, trainerId, id)).toMatchObject({
      videoId: null,
      videoTitle: null,
      videoAuthor: null,
    });
  });

  it("refuses an unavailable video but keeps one that could not be checked", async () => {
    const trainerId = await newTrainer();
    expect(
      await saveExercise(
        db.prisma,
        simulatedLookup,
        trainerId,
        exercise({ videoId: "missing0000" }),
      ),
    ).toEqual({ ok: false, reason: "video-unavailable" });
    expect(await listExercises(db.prisma, trainerId)).toEqual([]);

    const offline: VideoLookup = async () => ({ status: "unknown" });
    await saveExercise(db.prisma, offline, trainerId, exercise({ videoId: "bbbbbbbbbbb" }));
    expect(await listExercises(db.prisma, trainerId)).toMatchObject([
      { videoId: "bbbbbbbbbbb", videoTitle: null },
    ]);
  });

  it("stops at the library limit", async () => {
    const trainerId = await newTrainer();
    await db.prisma.exercise.createMany({
      data: Array.from({ length: LIBRARY_LIMITS.exercises }, (_, i) => ({
        trainerId,
        name: `E${i}`,
      })),
    });
    expect(await saveExercise(db.prisma, simulatedLookup, trainerId, exercise())).toEqual({
      ok: false,
      reason: "limit",
    });
  });
});

describe("one trainer's library is closed to another", () => {
  it("cannot read, change, delete or borrow it", async () => {
    const [owner, other] = [await newTrainer(), await newTrainer()];
    const exerciseId = await save(owner);
    const saved = await saveFood(db.prisma, owner, food);
    const foodId = saved.ok ? saved.id : "";
    const templateId = (await createTemplate(db.prisma, owner, "Mine"))!;
    const theirs = (await createTemplate(db.prisma, other, "Theirs"))!;

    expect(await findExercise(db.prisma, other, exerciseId)).toBeNull();
    expect(await findFood(db.prisma, other, foodId)).toBeNull();
    expect(await findTemplate(db.prisma, other, templateId)).toBeNull();
    expect(await saveExercise(db.prisma, simulatedLookup, other, exercise(), exerciseId)).toEqual({
      ok: false,
      reason: "not-found",
    });
    expect(await saveFood(db.prisma, other, food, foodId)).toEqual({
      ok: false,
      reason: "not-found",
    });
    expect(await deleteExercise(db.prisma, other, exerciseId)).toBe("not-found");
    expect(await deleteFood(db.prisma, other, foodId)).toBe("not-found");
    expect(await renameTemplate(db.prisma, other, templateId, "Taken")).toBe(false);
    await deleteTemplate(db.prisma, other, templateId);
    expect(await findTemplate(db.prisma, owner, templateId)).toMatchObject({ name: "Mine" });

    for (const [template, item] of [
      [templateId, { kind: "NOTE", note: "hi" }],
      [theirs, { kind: "EXERCISE", exerciseId, details: null }],
      [theirs, { kind: "FOOD", foodId, details: null }],
    ] as const) {
      expect(await addTemplateItem(db.prisma, other, template, item)).toBe("not-found");
    }
    // The database refuses it too, whatever the application does.
    await expect(
      db.prisma.templateItem.create({
        data: { templateId: theirs, trainerId: other, position: 0, kind: "EXERCISE", exerciseId },
      }),
    ).rejects.toThrow(/foreign key/i);
  });
});

describe("templates", () => {
  async function filled() {
    const trainerId = await newTrainer();
    const exerciseId = await save(trainerId);
    const templateId = (await createTemplate(db.prisma, trainerId, "Day A"))!;
    for (const item of [
      { kind: "NOTE", note: "Warm up" },
      { kind: "EXERCISE", exerciseId, details: "Slowly" },
      { kind: "NOTE", note: "Stretch" },
    ] as const) {
      expect(await addTemplateItem(db.prisma, trainerId, templateId, item)).toBe("added");
    }
    const items = async () => (await findTemplate(db.prisma, trainerId, templateId))!.items;
    const order = async () => (await items()).map((i) => i.note ?? i.exercise!.name);
    return { trainerId, templateId, exerciseId, items, order };
  }

  it("keeps order through moves and removals, and follows library edits", async () => {
    const { trainerId, templateId, exerciseId, items, order } = await filled();
    const [first, , last] = await items();

    await moveTemplateItem(db.prisma, trainerId, last!.id, "up");
    expect(await order()).toEqual(["Warm up", "Stretch", "Goblet squat"]);
    await moveTemplateItem(db.prisma, trainerId, first!.id, "up");
    await moveTemplateItem(db.prisma, trainerId, first!.id, "down");
    expect(await order()).toEqual(["Stretch", "Warm up", "Goblet squat"]);

    await removeTemplateItem(db.prisma, trainerId, first!.id);
    await save(trainerId, exercise({ name: "Front squat" }), exerciseId);
    await addTemplateItem(db.prisma, trainerId, templateId, { kind: "NOTE", note: "Cool down" });
    expect(await order()).toEqual(["Stretch", "Front squat", "Cool down"]);
  });

  it("protects entries in use until the template lets go", async () => {
    const { trainerId, templateId, exerciseId } = await filled();
    expect(await deleteExercise(db.prisma, trainerId, exerciseId)).toBe("in-use");
    await expect(db.prisma.exercise.delete({ where: { id: exerciseId } })).rejects.toThrow();
    await deleteTemplate(db.prisma, trainerId, templateId);
    expect(await deleteExercise(db.prisma, trainerId, exerciseId)).toBe("deleted");
  });

  it("caps the number of items", async () => {
    const trainerId = await newTrainer();
    const templateId = (await createTemplate(db.prisma, trainerId, "Long"))!;
    await db.prisma.templateItem.createMany({
      data: Array.from({ length: LIBRARY_LIMITS.templateItems }, (_, position) => ({
        templateId,
        trainerId,
        position,
        kind: "NOTE" as const,
        note: "n",
      })),
    });
    expect(
      await addTemplateItem(db.prisma, trainerId, templateId, { kind: "NOTE", note: "one more" }),
    ).toBe("limit");
  });

  it("goes with its trainer's account, library and all", async () => {
    const { trainerId } = await filled();
    const { userId } = await db.prisma.trainerProfile.findUniqueOrThrow({
      where: { id: trainerId },
    });
    await db.prisma.user.delete({ where: { id: userId } });
    for (const count of [
      db.prisma.exercise.count({ where: { trainerId } }),
      db.prisma.template.count({ where: { trainerId } }),
      db.prisma.templateItem.count({ where: { trainerId } }),
    ]) {
      expect(await count).toBe(0);
    }
  });
});
