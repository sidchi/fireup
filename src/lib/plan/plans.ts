/**
 * Plans, sessions and their items. Every function takes the trainer's id, which must come from
 * the session cookie, and puts it in the query itself: another trainer's row is simply absent.
 */
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { FileStore } from "@/lib/files/store";
import type { TemplateItemInput } from "@/lib/library/forms";
import { swapPositions } from "@/lib/library/positions";

import { removeBlobs } from "./attachments";
import { PLAN_LIMITS } from "./limits";
import { snapshotItem } from "./snapshot";

const ownClient = (trainerId: string) => ({ trainerId });
const ownPlan = (trainerId: string) => ({ clientProfile: ownClient(trainerId) });
export const ownSession = (trainerId: string) => ({ plan: ownPlan(trainerId) });

export function findClientWithPlans(prisma: PrismaClient, trainerId: string, clientId: string) {
  return prisma.clientProfile.findUnique({
    where: { id: clientId, ...ownClient(trainerId) },
    select: {
      id: true,
      user: { select: { name: true } },
      plans: {
        orderBy: { createdAt: "desc" },
        include: { _count: { select: { sessions: true } } },
      },
    },
  });
}

export function findPlan(prisma: PrismaClient, trainerId: string, planId: string) {
  return prisma.plan.findUnique({
    where: { id: planId, ...ownPlan(trainerId) },
    include: {
      clientProfile: { select: { id: true, user: { select: { name: true } } } },
      sessions: {
        orderBy: { createdAt: "asc" },
        include: { _count: { select: { items: true, attachments: true } } },
      },
    },
  });
}

export function findSession(prisma: PrismaClient, trainerId: string, sessionId: string) {
  return prisma.session.findUnique({
    where: { id: sessionId, ...ownSession(trainerId) },
    include: {
      plan: { select: { id: true, title: true } },
      items: { orderBy: { position: "asc" } },
      attachments: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
    },
  });
}

export type CreateResult = { ok: true; id: string } | { ok: false; reason: "limit" | "not-found" };

export async function createPlan(
  prisma: PrismaClient,
  trainerId: string,
  clientId: string,
  data: { title: string; notes: string | null },
): Promise<CreateResult> {
  const client = await prisma.clientProfile.findUnique({
    where: { id: clientId, ...ownClient(trainerId) },
    select: { _count: { select: { plans: true } } },
  });
  if (!client) return { ok: false, reason: "not-found" };
  if (client._count.plans >= PLAN_LIMITS.plansPerClient) return { ok: false, reason: "limit" };
  const plan = await prisma.plan.create({ data: { ...data, clientProfileId: clientId } });
  return { ok: true, id: plan.id };
}

/** An unscheduled session, filled from a template if one is named. */
export async function createSession(
  prisma: PrismaClient,
  trainerId: string,
  planId: string,
  { title, templateId }: { title: string; templateId: string | null },
): Promise<CreateResult> {
  return prisma.$transaction(async (tx): Promise<CreateResult> => {
    const plan = await tx.plan.findUnique({
      where: { id: planId, ...ownPlan(trainerId) },
      select: { _count: { select: { sessions: true } } },
    });
    if (!plan) return { ok: false, reason: "not-found" };
    if (plan._count.sessions >= PLAN_LIMITS.sessionsPerPlan) return { ok: false, reason: "limit" };

    let items: Prisma.SessionItemCreateWithoutSessionInput[] = [];
    if (templateId) {
      const template = await tx.template.findUnique({
        where: { id: templateId, trainerId },
        include: {
          items: { orderBy: { position: "asc" }, include: { exercise: true, food: true } },
        },
      });
      if (!template) return { ok: false, reason: "not-found" };
      items = template.items.map((item, position) => ({ ...snapshotItem(item), position }));
    }
    const session = await tx.session.create({
      data: { planId, title, items: { create: items } },
    });
    return { ok: true, id: session.id };
  });
}

export type AddItemResult = "added" | "limit" | "not-found";

const POSITION_ATTEMPTS = 3;

/** Appends a copy of a library entry, or a note. */
export async function addSessionItem(
  prisma: PrismaClient,
  trainerId: string,
  sessionId: string,
  input: TemplateItemInput,
): Promise<AddItemResult> {
  const append = () =>
    prisma.$transaction(async (tx): Promise<AddItemResult> => {
      const session = await tx.session.findUnique({
        where: { id: sessionId, ...ownSession(trainerId) },
      });
      if (!session) return "not-found";

      const exercise =
        input.kind === "EXERCISE"
          ? await tx.exercise.findUnique({ where: { id: input.exerciseId, trainerId } })
          : null;
      const food =
        input.kind === "FOOD"
          ? await tx.food.findUnique({ where: { id: input.foodId, trainerId } })
          : null;
      if (input.kind !== "NOTE" && !exercise && !food) return "not-found";

      const { _count, _max } = await tx.sessionItem.aggregate({
        where: { sessionId },
        _count: true,
        _max: { position: true },
      });
      if (_count >= PLAN_LIMITS.itemsPerSession) return "limit";
      await tx.sessionItem.create({
        data: {
          ...snapshotItem({ ...input, exercise, food }),
          sessionId,
          position: (_max.position ?? -1) + 1,
        },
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

export async function removeSessionItem(
  prisma: PrismaClient,
  trainerId: string,
  itemId: string,
): Promise<void> {
  await prisma.sessionItem.deleteMany({ where: { id: itemId, session: ownSession(trainerId) } });
}

/** Swaps an item with its neighbour. Does nothing at either end. */
export async function moveSessionItem(
  prisma: PrismaClient,
  trainerId: string,
  itemId: string,
  direction: "up" | "down",
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const item = await tx.sessionItem.findUnique({
      where: { id: itemId, session: ownSession(trainerId) },
    });
    if (!item) return;
    const up = direction === "up";
    const other = await tx.sessionItem.findFirst({
      where: {
        sessionId: item.sessionId,
        position: up ? { lt: item.position } : { gt: item.position },
      },
      orderBy: { position: up ? "desc" : "asc" },
    });
    if (!other) return;
    await swapPositions(
      (id, position) => tx.sessionItem.update({ where: { id }, data: { position } }),
      item,
      other,
    );
  });
}

/** Deletes a session and its files. Returns the plan it belonged to, or null if not found. */
export async function deleteSession(
  prisma: PrismaClient,
  store: FileStore,
  trainerId: string,
  sessionId: string,
): Promise<string | null> {
  const session = await prisma.session.findUnique({
    where: { id: sessionId, ...ownSession(trainerId) },
    select: { planId: true, attachments: { select: { storageKey: true } } },
  });
  if (!session) return null;
  await prisma.session.deleteMany({ where: { id: sessionId } });
  await removeBlobs(
    store,
    session.attachments.map((file) => file.storageKey),
  );
  return session.planId;
}

/** Deletes a plan, its sessions and their files. Returns the client it was for. */
export async function deletePlan(
  prisma: PrismaClient,
  store: FileStore,
  trainerId: string,
  planId: string,
): Promise<string | null> {
  const plan = await prisma.plan.findUnique({
    where: { id: planId, ...ownPlan(trainerId) },
    select: {
      clientProfileId: true,
      sessions: { select: { attachments: { select: { storageKey: true } } } },
    },
  });
  if (!plan) return null;
  await prisma.plan.deleteMany({ where: { id: planId } });
  await removeBlobs(
    store,
    plan.sessions.flatMap((session) => session.attachments.map((file) => file.storageKey)),
  );
  return plan.clientProfileId;
}
