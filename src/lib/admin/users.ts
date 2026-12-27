/**
 * Accounts as an admin sees them: who they are and what they may do. Never what is in them —
 * no plans, sessions, messages, replies, notes or measurements.
 */
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { UserRole } from "@/generated/prisma/enums";
import { usagePeriod } from "@/lib/dispatch/quota";

export const USERS_PAGE_SIZE = 25;

const summary = {
  id: true,
  name: true,
  email: true,
  role: true,
  createdAt: true,
  suspendedAt: true,
  trainerProfile: { select: { businessName: true } },
} satisfies Prisma.UserSelect;

export type UserFilter = {
  /** Matches part of a name, address or business name. */
  query?: string;
  role?: UserRole;
  /** Starts at 1. */
  page?: number;
};

export async function listUsers(
  prisma: PrismaClient,
  { query, role, page = 1 }: UserFilter,
  /** SQLite's LIKE ignores ASCII case by itself; Postgres has to be asked. */
  insensitive: boolean = false,
) {
  const text = query?.trim();
  const match = { contains: text, ...(insensitive && { mode: "insensitive" as const }) };
  const rows = await prisma.user.findMany({
    where: {
      ...(role && { role }),
      ...(text && {
        OR: [{ name: match }, { email: match }, { trainerProfile: { businessName: match } }],
      }),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * USERS_PAGE_SIZE,
    take: USERS_PAGE_SIZE + 1,
    select: summary,
  });
  return { users: rows.slice(0, USERS_PAGE_SIZE), hasMore: rows.length > USERS_PAGE_SIZE };
}

export async function findUserDetail(prisma: PrismaClient, userId: string, now: Date = new Date()) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      ...summary,
      emailVerifiedAt: true,
      suspendedReason: true,
      trainerProfile: {
        select: {
          id: true,
          businessName: true,
          specialty: true,
          subscriptionTier: true,
          monthlyMessageQuota: true,
          billing: { select: { status: true } },
          messageUsage: { where: { period: usagePeriod(now) }, select: { used: true } },
          _count: { select: { clients: true } },
        },
      },
      _count: { select: { clientProfiles: true } },
    },
  });
  if (!user) return null;
  const { trainerProfile, _count, ...account } = user;
  return {
    ...account,
    trainersCount: _count.clientProfiles,
    trainer: trainerProfile && {
      businessName: trainerProfile.businessName,
      specialty: trainerProfile.specialty,
      tier: trainerProfile.subscriptionTier,
      quota: trainerProfile.monthlyMessageQuota,
      used: trainerProfile.messageUsage[0]?.used ?? 0,
      clients: trainerProfile._count.clients,
      /** Stripe's status, if they have ever subscribed. */
      subscription: trainerProfile.billing?.status ?? null,
    },
    /** Whether `grantAdmin` would accept this account. */
    canBecomeAdmin:
      user.role === "TRAINER" &&
      !trainerProfile &&
      _count.clientProfiles === 0 &&
      user.emailVerifiedAt !== null &&
      user.suspendedAt === null,
  };
}
