import type { Metadata } from "next";
import Link from "next/link";

import { AreaShell } from "@/components/area-shell";
import { TIER_QUOTAS } from "@/lib/admin/tiers";
import { requireRole } from "@/lib/auth/server";
import { createBilling } from "@/lib/billing/create";
import { syncCustomer } from "@/lib/billing/sync";
import { getPrisma } from "@/lib/db";
import { findUsage } from "@/lib/dispatch/quota";
import { consumeRateLimit } from "@/lib/rate-limit";
import { requireTrainerProfile } from "@/lib/trainer/require-profile";

import { manage, upgrade } from "./actions";

export const metadata: Metadata = { title: "Plan and billing" };

const MESSAGES: Record<string, string> = {
  unavailable: "Payments are not set up here yet.",
  limit: "Too many attempts. Try again in an hour.",
  error: "The payment service could not be reached. Try again shortly.",
  "not-found": "There is no subscription to manage yet.",
};

/**
 * Back from paying, the webhook may not have arrived yet, so ask. Safe to do on a GET: it
 * only copies what the provider already says.
 */
async function refreshAfterCheckout(trainerId: string) {
  const prisma = getPrisma();
  const billing = createBilling(process.env);
  const account = await prisma.billingAccount.findUnique({ where: { trainerId } });
  if (!billing || !account) return;
  const limit = { scope: "billing-refresh", subject: trainerId, limit: 20, windowMs: 3_600_000 };
  if (!(await consumeRateLimit(prisma, limit))) return;
  try {
    await syncCustomer(prisma, billing.provider, account.customerId);
  } catch (error) {
    console.error(`[billing] refresh failed (${(error as Error).name})`);
  }
}

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ result?: string; checkout?: string }>;
}) {
  const user = await requireRole("/trainer/billing", "TRAINER");
  const { id } = await requireTrainerProfile("/trainer/billing");
  const { result, checkout } = await searchParams;
  if (checkout === "success") await refreshAfterCheckout(id);

  const prisma = getPrisma();
  const [{ subscriptionTier, billing: account }, { used, quota }] = await Promise.all([
    prisma.trainerProfile.findUniqueOrThrow({
      where: { id },
      select: { subscriptionTier: true, billing: true },
    }),
    findUsage(prisma, id, new Date()),
  ]);
  const available = createBilling(process.env) !== null;
  const notice = result && Object.hasOwn(MESSAGES, result) ? MESSAGES[result] : null;
  const ends = account?.currentPeriodEnd?.toISOString().slice(0, 10);
  const button = "bg-brand rounded-lg px-4 py-2 font-medium text-white";

  return (
    <AreaShell title="Plan and billing" userName={user.name}>
      <p>
        <Link href="/trainer" className="underline">
          Back to trainer home
        </Link>
      </p>
      {notice && (
        <p role="status" className="mt-4">
          {notice}
        </p>
      )}

      <h2 className="mt-6 font-semibold">
        You are on the {subscriptionTier === "PRO" ? "Pro" : "Free"} plan
      </h2>
      <p className="mt-1 text-sm">
        {used} of {quota} plan messages used this month.
      </p>
      {account?.status === "past_due" && (
        <p className="mt-3 text-sm text-red-700">
          The last payment failed. Update your card to keep Pro.
        </p>
      )}
      {account?.entitled && ends && (
        <p className="mt-3 text-sm">
          {account.cancelAtPeriodEnd ? `Pro ends on ${ends}.` : `Renews on ${ends}.`}
        </p>
      )}

      <table className="mt-6 text-sm">
        <caption className="text-left font-semibold">Plans</caption>
        <tbody>
          <tr>
            <th scope="row" className="pr-6 text-left font-medium">
              Free
            </th>
            <td>{TIER_QUOTAS.FREE} plan messages a month</td>
          </tr>
          <tr>
            <th scope="row" className="pr-6 text-left font-medium">
              Pro
            </th>
            <td>{TIER_QUOTAS.PRO} plan messages a month</td>
          </tr>
        </tbody>
      </table>

      {!available ? (
        <p className="mt-6 text-sm">{MESSAGES.unavailable}</p>
      ) : (
        <div className="mt-6 flex flex-wrap gap-3">
          {!account?.entitled && (
            <form action={upgrade}>
              <button type="submit" className={button}>
                Upgrade to Pro
              </button>
            </form>
          )}
          {account?.subscriptionId && (
            <form action={manage}>
              <button type="submit" className="rounded-lg border px-4 py-2 font-medium">
                Manage subscription
              </button>
            </form>
          )}
        </div>
      )}
    </AreaShell>
  );
}
