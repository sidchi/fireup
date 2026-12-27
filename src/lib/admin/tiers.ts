import type { SubscriptionTier } from "@/generated/prisma/enums";

/** The monthly message quota each tier starts with. Billing (roadmap item 18) will use these. */
export const TIER_QUOTAS: Record<SubscriptionTier, number> = { FREE: 500, PRO: 5000 };

/** The most an admin can grant: a typing slip should not uncap a shared sending number. */
export const MAX_MONTHLY_QUOTA = 100_000;

/** A whole number from 0 to the maximum, or null. */
export function parseQuota(value: string): number | null {
  if (!/^\s*\d{1,6}\s*$/.test(value)) return null;
  const quota = Number(value);
  return quota <= MAX_MONTHLY_QUOTA ? quota : null;
}
