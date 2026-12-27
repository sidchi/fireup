/**
 * Delivery health and signs of abuse. Counts, ids and machine codes only: never an address,
 * subject or body, which are health data.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import type { ConsentSource, MessageStatus } from "@/generated/prisma/enums";
import { usagePeriod } from "@/lib/dispatch/quota";

import { RETRY_WINDOW_MS } from "./manage";

export const STATUS_DAYS = 7;
export const SIGNAL_DAYS = 30;
const PROBLEM_LIMIT = 25;
const SIGNAL_LIMIT = 10;
const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (now: Date, days: number) => new Date(now.getTime() - days * DAY_MS);

export async function countAccounts(prisma: PrismaClient) {
  const [roles, suspended] = await Promise.all([
    prisma.user.groupBy({ by: ["role"], _count: true }),
    prisma.user.count({ where: { suspendedAt: { not: null } } }),
  ]);
  const count = (role: string) => roles.find((row) => row.role === role)?._count ?? 0;
  return {
    trainers: count("TRAINER"),
    clients: count("CLIENT"),
    admins: count("ADMIN"),
    suspended,
  };
}

/** Messages created in the last week, by where they are now. */
export async function countMessages(prisma: PrismaClient, now: Date = new Date()) {
  const rows = await prisma.message.groupBy({
    by: ["status"],
    where: { createdAt: { gte: daysAgo(now, STATUS_DAYS) } },
    _count: true,
  });
  return Object.fromEntries(rows.map((row) => [row.status, row._count])) as Partial<
    Record<MessageStatus, number>
  >;
}

/** The latest messages of the past week that did not get through. */
export async function listProblems(prisma: PrismaClient, now: Date = new Date()) {
  const rows = await prisma.message.findMany({
    where: {
      status: { in: ["FAILED", "DEAD", "BLOCKED"] },
      createdAt: { gte: daysAgo(now, STATUS_DAYS) },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: PROBLEM_LIMIT,
    select: {
      id: true,
      status: true,
      lastError: true,
      attempts: true,
      createdAt: true,
      channel: { select: { type: true } },
      clientProfile: {
        select: { trainer: { select: { userId: true, businessName: true } } },
      },
    },
  });
  return rows.map(({ channel, clientProfile, ...message }) => ({
    ...message,
    channel: channel.type,
    trainer: clientProfile.trainer,
    retryable:
      message.status === "DEAD" && now.getTime() - message.createdAt.getTime() < RETRY_WINDOW_MS,
  }));
}

export type TrainerSignal = {
  userId: string;
  businessName: string;
  suspended: boolean;
  used: number;
  quota: number;
  /** Clients who reported this trainer's mail as spam. */
  complaints: number;
  /** Clients who unsubscribed or wrote STOP. */
  optOuts: number;
};

const OPT_OUT_SOURCES: ConsentSource[] = ["SPAM_COMPLAINT", "UNSUBSCRIBE_LINK", "INBOUND_KEYWORD"];

/**
 * Trainers worth a look: complaints first, then opt-outs, then volume. A STOP or unsubscribe
 * withdraws consent from every trainer the person had, so it counts against each.
 */
export async function listTrainerSignals(
  prisma: PrismaClient,
  now: Date = new Date(),
): Promise<TrainerSignal[]> {
  const [withdrawals, usage] = await Promise.all([
    prisma.consentEvent.findMany({
      where: {
        action: "REVOKED",
        source: { in: OPT_OUT_SOURCES },
        createdAt: { gte: daysAgo(now, SIGNAL_DAYS) },
      },
      select: { source: true, clientProfile: { select: { id: true, trainerId: true } } },
    }),
    prisma.messageUsage.findMany({
      where: { period: usagePeriod(now), used: { gt: 0 } },
      orderBy: { used: "desc" },
      take: SIGNAL_LIMIT,
    }),
  ]);

  // Distinct clients, so one person toggling STOP and START counts once.
  const complained = new Map<string, Set<string>>();
  const left = new Map<string, Set<string>>();
  for (const { source, clientProfile } of withdrawals) {
    const into = source === "SPAM_COMPLAINT" ? complained : left;
    const clients = into.get(clientProfile.trainerId) ?? new Set<string>();
    into.set(clientProfile.trainerId, clients.add(clientProfile.id));
  }

  const ids = new Set([...complained.keys(), ...left.keys(), ...usage.map((u) => u.trainerId)]);
  const trainers = await prisma.trainerProfile.findMany({
    where: { id: { in: [...ids] } },
    select: {
      id: true,
      userId: true,
      businessName: true,
      monthlyMessageQuota: true,
      user: { select: { suspendedAt: true } },
      messageUsage: { where: { period: usagePeriod(now) }, select: { used: true } },
    },
  });
  return trainers
    .map((trainer) => ({
      userId: trainer.userId,
      businessName: trainer.businessName,
      suspended: trainer.user.suspendedAt !== null,
      used: trainer.messageUsage[0]?.used ?? 0,
      quota: trainer.monthlyMessageQuota,
      complaints: complained.get(trainer.id)?.size ?? 0,
      optOuts: left.get(trainer.id)?.size ?? 0,
    }))
    .sort((a, b) => b.complaints - a.complaints || b.optOuts - a.optOuts || b.used - a.used)
    .slice(0, SIGNAL_LIMIT);
}
