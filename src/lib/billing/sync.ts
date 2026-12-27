/**
 * Copies the provider's view of a customer into the database. Events only say that something
 * changed; what it changed to is always fetched. So redelivered, reordered and lost events all
 * come out the same, as long as one of them, or a visit to the billing page, gets through.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { recordAudit } from "@/lib/admin/audit";
import { TIER_QUOTAS } from "@/lib/admin/tiers";

import { BILLING_ACTOR } from "./actor";
import { currentSubscription, isEntitled } from "./plan";
import type { BillingProvider } from "./provider";

export type SyncResult =
  | "synced"
  /** A fetch that started later has already been saved. */
  | "stale"
  /** Not a customer of ours. */
  | "unknown";

export async function syncCustomer(
  prisma: PrismaClient,
  provider: BillingProvider,
  customerId: string,
  now: () => Date = () => new Date(),
): Promise<SyncResult> {
  const known = await prisma.billingAccount.findUnique({
    where: { customerId },
    select: { id: true },
  });
  if (!known) return "unknown";

  // Taken before the request: the answer is at least this fresh.
  const fetchedAt = now();
  const subscriptions = await provider.listSubscriptions(customerId);
  const subscription = currentSubscription(subscriptions, provider.priceId);
  const entitled = isEntitled(subscription?.status ?? null);

  return prisma.$transaction(async (tx) => {
    // Written first: it locks the row, so what is read next cannot change underneath.
    const { count } = await tx.billingAccount.updateMany({
      where: { customerId, OR: [{ syncedAt: null }, { syncedAt: { lte: fetchedAt } }] },
      data: { syncedAt: fetchedAt },
    });
    if (count === 0) return "stale";

    const before = await tx.billingAccount.findUniqueOrThrow({
      where: { customerId },
      select: {
        entitled: true,
        trainerId: true,
        trainer: { select: { userId: true, subscriptionTier: true } },
      },
    });
    await tx.billingAccount.update({
      where: { customerId },
      data: {
        subscriptionId: subscription?.id ?? null,
        status: subscription?.status ?? null,
        entitled,
        cancelAtPeriodEnd: subscription?.cancelAtPeriodEnd ?? false,
        currentPeriodEnd: subscription?.currentPeriodEnd ?? null,
      },
    });

    // Only a change of entitlement moves the tier, so a renewal does not reset a quota an
    // admin raised, and an unpaid trainer an admin made Pro stays Pro.
    const tier = entitled ? "PRO" : "FREE";
    if (entitled !== before.entitled && tier !== before.trainer.subscriptionTier) {
      await tx.trainerProfile.update({
        where: { id: before.trainerId },
        data: { subscriptionTier: tier, monthlyMessageQuota: TIER_QUOTAS[tier] },
      });
      const detail = `${before.trainer.subscriptionTier} -> ${tier}`;
      await recordAudit(
        tx,
        {
          actorId: BILLING_ACTOR,
          action: "TIER_CHANGED",
          targetUserId: before.trainer.userId,
          detail,
        },
        fetchedAt,
      );
    }
    return "synced";
  });
}
