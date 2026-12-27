/**
 * The changes an admin can make. Each one checks the actor inside its transaction, changes the
 * row only if it is still in the expected state, and records an audit event with it.
 */
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { SubscriptionTier, SuspensionReason } from "@/generated/prisma/enums";
import { DEFAULT_TTL_MS, requeueMessage } from "@/lib/messaging/queue";

import { type AuditEntry, recordAudit } from "./audit";
import { MAX_MONTHLY_QUOTA, TIER_QUOTAS } from "./tiers";

export type ManageResult =
  | "done"
  /** Already so, or changed by someone else meanwhile. Nothing was recorded. */
  | "unchanged"
  | "not-found"
  /** The actor is not an admin, or the target may not be changed this way. */
  | "not-allowed";

type Change = (
  tx: Prisma.TransactionClient,
) => Promise<Exclude<ManageResult, "done"> | Omit<AuditEntry, "actorId">>;

async function asAdmin(
  prisma: PrismaClient,
  actorId: string,
  now: Date,
  change: Change,
): Promise<ManageResult> {
  return prisma.$transaction(async (tx) => {
    const actor = await tx.user.count({
      where: { id: actorId, role: "ADMIN", suspendedAt: null },
    });
    if (actor === 0) return "not-allowed";
    const outcome = await change(tx);
    if (typeof outcome === "string") return outcome;
    await recordAudit(tx, { actorId, ...outcome }, now);
    return "done";
  });
}

/**
 * Signs the account out and stops its messages at once. An admin cannot be suspended: remove
 * the role first, so that nobody can lock out the other admins in one step.
 */
export function suspendUser(
  prisma: PrismaClient,
  actorId: string,
  userId: string,
  reason: SuspensionReason,
  now: Date = new Date(),
) {
  return asAdmin(prisma, actorId, now, async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId }, select: { role: true } });
    if (!user) return "not-found";
    if (user.role === "ADMIN") return "not-allowed";
    const { count } = await tx.user.updateMany({
      where: { id: userId, suspendedAt: null },
      data: { suspendedAt: now, suspendedReason: reason },
    });
    if (count === 0) return "unchanged";
    return { action: "USER_SUSPENDED", targetUserId: userId, detail: reason };
  });
}

export function unsuspendUser(
  prisma: PrismaClient,
  actorId: string,
  userId: string,
  now: Date = new Date(),
) {
  return asAdmin(prisma, actorId, now, async (tx) => {
    const { count } = await tx.user.updateMany({
      where: { id: userId, suspendedAt: { not: null } },
      data: { suspendedAt: null, suspendedReason: null },
    });
    if (count === 0) return "unchanged";
    return { action: "USER_UNSUSPENDED", targetUserId: userId };
  });
}

/**
 * Only an account that is neither a trainer nor a client can become an admin (the same rule as
 * the first admin's), and only once its email address has been proven.
 */
export function grantAdmin(
  prisma: PrismaClient,
  actorId: string,
  userId: string,
  now: Date = new Date(),
) {
  return asAdmin(prisma, actorId, now, async (tx) => {
    const { count } = await tx.user.updateMany({
      where: {
        id: userId,
        role: "TRAINER",
        trainerProfile: null,
        clientProfiles: { none: {} },
        emailVerifiedAt: { not: null },
        suspendedAt: null,
      },
      data: { role: "ADMIN" },
    });
    if (count === 0) return "not-allowed";
    return { action: "ADMIN_GRANTED", targetUserId: userId };
  });
}

/** Never your own, so the last admin cannot remove themselves. */
export function revokeAdmin(
  prisma: PrismaClient,
  actorId: string,
  userId: string,
  now: Date = new Date(),
) {
  return asAdmin(prisma, actorId, now, async (tx) => {
    if (userId === actorId) return "not-allowed";
    const { count } = await tx.user.updateMany({
      where: { id: userId, role: "ADMIN" },
      data: { role: "TRAINER" },
    });
    if (count === 0) return "unchanged";
    return { action: "ADMIN_REVOKED", targetUserId: userId };
  });
}

async function findTrainer(tx: Prisma.TransactionClient, userId: string) {
  return tx.trainerProfile.findUnique({
    where: { userId },
    select: { subscriptionTier: true, monthlyMessageQuota: true },
  });
}

/** Sets the tier and resets the quota to what the tier includes. */
export function setTier(
  prisma: PrismaClient,
  actorId: string,
  userId: string,
  tier: SubscriptionTier,
  now: Date = new Date(),
) {
  return asAdmin(prisma, actorId, now, async (tx) => {
    const trainer = await findTrainer(tx, userId);
    if (!trainer) return "not-found";
    const { count } = await tx.trainerProfile.updateMany({
      where: { userId, subscriptionTier: { not: tier } },
      data: { subscriptionTier: tier, monthlyMessageQuota: TIER_QUOTAS[tier] },
    });
    if (count === 0) return "unchanged";
    const detail = `${trainer.subscriptionTier} -> ${tier}`;
    return { action: "TIER_CHANGED", targetUserId: userId, detail };
  });
}

/** Overrides the tier's quota. Messages already charged this month stay charged. */
export function setQuota(
  prisma: PrismaClient,
  actorId: string,
  userId: string,
  quota: number,
  now: Date = new Date(),
) {
  if (!Number.isInteger(quota) || quota < 0 || quota > MAX_MONTHLY_QUOTA) {
    throw new RangeError("quota out of range");
  }
  return asAdmin(prisma, actorId, now, async (tx) => {
    const trainer = await findTrainer(tx, userId);
    if (!trainer) return "not-found";
    const before = trainer.monthlyMessageQuota;
    const { count } = await tx.trainerProfile.updateMany({
      where: { userId, monthlyMessageQuota: { not: quota } },
      data: { monthlyMessageQuota: quota },
    });
    if (count === 0) return "unchanged";
    return { action: "QUOTA_CHANGED", targetUserId: userId, detail: `${before} -> ${quota}` };
  });
}

/** Dead letters older than this are not offered for retry. */
export const RETRY_WINDOW_MS = DEFAULT_TTL_MS;

/**
 * Puts a recent dead letter back on the queue. The age limit keeps yesterday's workout unsent,
 * and keeps the retry inside the time Resend remembers the idempotency key.
 */
export function retryDeadLetter(
  prisma: PrismaClient,
  actorId: string,
  messageId: string,
  now: Date = new Date(),
) {
  return asAdmin(prisma, actorId, now, async (tx) => {
    const message = await tx.message.findUnique({
      where: { id: messageId },
      select: {
        createdAt: true,
        clientProfile: { select: { trainerId: true, trainer: { select: { userId: true } } } },
      },
    });
    if (!message) return "not-found";
    if (now.getTime() - message.createdAt.getTime() >= RETRY_WINDOW_MS) return "not-allowed";
    const { trainerId, trainer } = message.clientProfile;
    if (!(await requeueMessage(tx, trainerId, messageId, now))) return "unchanged";
    // The message id, which says nothing about who or what, identifies what was retried.
    return { action: "MESSAGE_RETRIED", targetUserId: trainer.userId, detail: messageId };
  });
}
