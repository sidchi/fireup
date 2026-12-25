/** Templates and their ordered items, scoped to a trainer like the rest of the library. */
import type { PrismaClient } from "@/generated/prisma/client";

import type { TemplateItemInput } from "./forms";
import { LIBRARY_LIMITS } from "./limits";

export function listTemplates(prisma: PrismaClient, trainerId: string) {
  return prisma.template.findMany({
    where: { trainerId },
    orderBy: [{ name: "asc" }, { createdAt: "asc" }],
    include: { _count: { select: { items: true } } },
  });
}

export function findTemplate(prisma: PrismaClient, trainerId: string, id: string) {
  return prisma.template.findUnique({
    where: { id, trainerId },
    include: { items: { orderBy: { position: "asc" }, include: { exercise: true, food: true } } },
  });
}

/** The new template's id, or null at the limit. */
export async function createTemplate(
  prisma: PrismaClient,
  trainerId: string,
  name: string,
): Promise<string | null> {
  if ((await prisma.template.count({ where: { trainerId } })) >= LIBRARY_LIMITS.templates) {
    return null;
  }
  return (await prisma.template.create({ data: { trainerId, name } })).id;
}

export async function renameTemplate(
  prisma: PrismaClient,
  trainerId: string,
  id: string,
  name: string,
): Promise<boolean> {
  const { count } = await prisma.template.updateMany({ where: { id, trainerId }, data: { name } });
  return count > 0;
}

export async function deleteTemplate(
  prisma: PrismaClient,
  trainerId: string,
  id: string,
): Promise<void> {
  await prisma.template.deleteMany({ where: { id, trainerId } });
}

export type AddItemResult = "added" | "limit" | "not-found";

const POSITION_ATTEMPTS = 3;

/** Appends an item. The template and the library entry must both belong to the trainer. */
export async function addTemplateItem(
  prisma: PrismaClient,
  trainerId: string,
  templateId: string,
  item: TemplateItemInput,
): Promise<AddItemResult> {
  const append = () =>
    prisma.$transaction(async (tx): Promise<AddItemResult> => {
      const template = await tx.template.findUnique({ where: { id: templateId, trainerId } });
      if (!template) return "not-found";
      if (
        (item.kind === "EXERCISE" &&
          !(await tx.exercise.findUnique({ where: { id: item.exerciseId, trainerId } }))) ||
        (item.kind === "FOOD" &&
          !(await tx.food.findUnique({ where: { id: item.foodId, trainerId } })))
      ) {
        return "not-found";
      }
      const { _count, _max } = await tx.templateItem.aggregate({
        where: { templateId },
        _count: true,
        _max: { position: true },
      });
      if (_count >= LIBRARY_LIMITS.templateItems) return "limit";
      await tx.templateItem.create({
        data: { ...item, templateId, trainerId, position: (_max.position ?? -1) + 1 },
      });
      return "added";
    });

  // Two concurrent appends can pick the same position on Postgres; the loser picks again.
  for (let attempt = 1; ; attempt++) {
    try {
      return await append();
    } catch (error) {
      if ((error as { code?: string }).code !== "P2002" || attempt === POSITION_ATTEMPTS) {
        throw error;
      }
    }
  }
}

export async function removeTemplateItem(
  prisma: PrismaClient,
  trainerId: string,
  itemId: string,
): Promise<void> {
  await prisma.templateItem.deleteMany({ where: { id: itemId, trainerId } });
}

/** Swaps an item with its neighbour. Does nothing at either end. */
export async function moveTemplateItem(
  prisma: PrismaClient,
  trainerId: string,
  itemId: string,
  direction: "up" | "down",
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const item = await tx.templateItem.findUnique({ where: { id: itemId, trainerId } });
    if (!item) return;
    const up = direction === "up";
    const other = await tx.templateItem.findFirst({
      where: {
        templateId: item.templateId,
        position: up ? { lt: item.position } : { gt: item.position },
      },
      orderBy: { position: up ? "desc" : "asc" },
    });
    if (!other) return;
    // Positions are unique and checked per statement, so step through an unused one.
    const place = (id: string, position: number) =>
      tx.templateItem.update({ where: { id }, data: { position } });
    await place(item.id, -1);
    await place(other.id, item.position);
    await place(item.id, other.position);
  });
}
