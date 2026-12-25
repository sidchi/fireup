/**
 * Exercises and food items. Every function takes the trainer's id, which must come from the
 * session, and puts it in the query itself: another trainer's row behaves as if it did not exist.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { consumeRateLimit } from "@/lib/rate-limit";

import type { ExerciseInput, FoodInput } from "./forms";
import { LIBRARY_LIMITS } from "./limits";
import type { VideoLookup } from "./video-lookup";

export type SaveResult =
  | { ok: true; id: string }
  | { ok: false; reason: "limit" | "not-found" | "video-unavailable" | "too-many-lookups" };

export type DeleteResult = "deleted" | "in-use" | "not-found";

const byName = [{ name: "asc" as const }, { createdAt: "asc" as const }];

export function listExercises(prisma: PrismaClient, trainerId: string) {
  return prisma.exercise.findMany({ where: { trainerId }, orderBy: byName });
}

export function findExercise(prisma: PrismaClient, trainerId: string, id: string) {
  return prisma.exercise.findUnique({ where: { id, trainerId } });
}

/**
 * Creates an exercise, or updates `id`. YouTube is asked only when the video changes, and only
 * outside any transaction, so a slow reply holds no locks.
 */
export async function saveExercise(
  prisma: PrismaClient,
  lookup: VideoLookup,
  trainerId: string,
  input: ExerciseInput,
  id?: string,
): Promise<SaveResult> {
  const existing = id ? await findExercise(prisma, trainerId, id) : null;
  if (id && !existing) return { ok: false, reason: "not-found" };
  if (!id && (await prisma.exercise.count({ where: { trainerId } })) >= LIBRARY_LIMITS.exercises) {
    return { ok: false, reason: "limit" };
  }

  let video: { videoTitle: string | null; videoAuthor: string | null } | undefined;
  if (input.videoId !== (existing?.videoId ?? null)) {
    video = { videoTitle: null, videoAuthor: null };
    if (input.videoId) {
      const allowed = await consumeRateLimit(prisma, {
        scope: "video-lookup",
        subject: trainerId,
        limit: LIBRARY_LIMITS.videoLookups,
        windowMs: 60 * 60 * 1000,
      });
      if (!allowed) return { ok: false, reason: "too-many-lookups" };
      const info = await lookup(input.videoId);
      if (info.status === "unavailable") return { ok: false, reason: "video-unavailable" };
      if (info.status === "found") video = { videoTitle: info.title, videoAuthor: info.author };
    }
  }

  const data = { ...input, ...video };
  const saved = id
    ? await prisma.exercise.update({ where: { id, trainerId }, data })
    : await prisma.exercise.create({ data: { ...data, trainerId } });
  return { ok: true, id: saved.id };
}

export async function deleteExercise(
  prisma: PrismaClient,
  trainerId: string,
  id: string,
): Promise<DeleteResult> {
  if ((await prisma.templateItem.count({ where: { trainerId, exerciseId: id } })) > 0) {
    return "in-use";
  }
  const { count } = await prisma.exercise.deleteMany({ where: { id, trainerId } });
  return count > 0 ? "deleted" : "not-found";
}

export function listFoods(prisma: PrismaClient, trainerId: string) {
  return prisma.food.findMany({ where: { trainerId }, orderBy: byName });
}

export function findFood(prisma: PrismaClient, trainerId: string, id: string) {
  return prisma.food.findUnique({ where: { id, trainerId } });
}

export async function saveFood(
  prisma: PrismaClient,
  trainerId: string,
  input: FoodInput,
  id?: string,
): Promise<SaveResult> {
  if (id) {
    const { count } = await prisma.food.updateMany({ where: { id, trainerId }, data: input });
    return count > 0 ? { ok: true, id } : { ok: false, reason: "not-found" };
  }
  if ((await prisma.food.count({ where: { trainerId } })) >= LIBRARY_LIMITS.foods) {
    return { ok: false, reason: "limit" };
  }
  const saved = await prisma.food.create({ data: { ...input, trainerId } });
  return { ok: true, id: saved.id };
}

export async function deleteFood(
  prisma: PrismaClient,
  trainerId: string,
  id: string,
): Promise<DeleteResult> {
  if ((await prisma.templateItem.count({ where: { trainerId, foodId: id } })) > 0) {
    return "in-use";
  }
  const { count } = await prisma.food.deleteMany({ where: { id, trainerId } });
  return count > 0 ? "deleted" : "not-found";
}
