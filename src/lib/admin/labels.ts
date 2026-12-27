import type { AuditAction, SubscriptionTier, SuspensionReason } from "@/generated/prisma/enums";

import type { DeleteResult } from "@/lib/privacy/delete";

import type { ManageResult } from "./manage";

export const ROLE_LABELS = { TRAINER: "Trainer", CLIENT: "Client", ADMIN: "Admin" } as const;

export const TIER_LABELS: Record<SubscriptionTier, string> = { FREE: "Free", PRO: "Pro" };

export const SUSPENSION_LABELS: Record<SuspensionReason, string> = {
  SPAM: "Spam",
  ABUSE: "Abusive content or behaviour",
  PAYMENT: "Payment problem",
  SECURITY: "Account security",
  OTHER: "Other",
};

export const AUDIT_LABELS: Record<AuditAction, string> = {
  USER_SUSPENDED: "Suspended account",
  USER_UNSUSPENDED: "Lifted suspension",
  ADMIN_GRANTED: "Made admin",
  ADMIN_REVOKED: "Removed admin",
  TIER_CHANGED: "Changed tier",
  QUOTA_CHANGED: "Changed quota",
  MESSAGE_RETRIED: "Retried a message",
  DATA_EXPORTED: "Exported their data",
  ACCOUNT_DELETED: "Deleted account",
};

const RESULTS: Record<ManageResult | DeleteResult | "invalid", string> = {
  deleted: "The account and its data were deleted.",
  "last-admin": "The only admin cannot be deleted.",
  "subscription-active": "Cancel the subscription first, or it would go on charging.",
  "billing-unavailable": "The payment provider could not be reached. Try again later.",
  done: "Saved.",
  unchanged: "Nothing changed: it was already so.",
  "not-found": "That no longer exists.",
  "not-allowed": "That is not allowed for this account or message.",
  invalid: "Check what you entered.",
};

/** The message for the `?result=` an action redirects with. Anything else is ignored. */
export function resultMessage(code: string | undefined): string | null {
  return code && Object.hasOwn(RESULTS, code) ? RESULTS[code as keyof typeof RESULTS] : null;
}
