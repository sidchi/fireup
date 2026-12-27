import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AdminShell } from "@/components/admin-shell";
import { SubscriptionTier, SuspensionReason } from "@/generated/prisma/enums";
import { resultMessage, ROLE_LABELS, SUSPENSION_LABELS, TIER_LABELS } from "@/lib/admin/labels";
import { MAX_MONTHLY_QUOTA, TIER_QUOTAS } from "@/lib/admin/tiers";
import { findUserDetail } from "@/lib/admin/users";
import { requireRole } from "@/lib/auth/server";
import { getPrisma } from "@/lib/db";
import { DELETE_CONFIRMATION } from "@/lib/privacy/policy";

import {
  changeQuota,
  changeTier,
  eraseAccount,
  makeAdmin,
  removeAdmin,
  suspend,
  unsuspend,
} from "../../actions";

export const metadata: Metadata = { title: "Account" };

const input = "mt-1 block rounded-lg border border-neutral-300 px-3 py-2";
const button = "bg-brand rounded-lg px-4 py-2 font-medium text-white";

export default async function UserPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ result?: string }>;
}) {
  const admin = await requireRole("/admin/users", "ADMIN");
  const [{ id }, { result }] = await Promise.all([params, searchParams]);
  const account = await findUserDetail(getPrisma(), id);
  if (!account) notFound();
  const { trainer } = account;
  const userId = <input type="hidden" name="userId" value={account.id} />;

  return (
    <AdminShell title={account.name} userName={admin.name} notice={resultMessage(result)}>
      <p className="mt-6 break-words">
        {[ROLE_LABELS[account.role], account.email].filter(Boolean).join(" · ")}
      </p>
      <p className="text-sm text-neutral-600">
        Joined {account.createdAt.toISOString().slice(0, 10)}
        {account.trainersCount > 0 && ` · client of ${account.trainersCount}`}
      </p>

      {trainer && (
        <section aria-labelledby="plan-heading" className="mt-8">
          <h2 id="plan-heading" className="font-semibold">
            {trainer.businessName}
          </h2>
          <p className="text-sm">
            {trainer.clients} clients · {TIER_LABELS[trainer.tier]} tier · {trainer.used} of{" "}
            {trainer.quota} messages used this month
          </p>
          {trainer.subscription && (
            <p className="text-sm">
              Subscription: {trainer.subscription}. A change in payment status will replace a tier
              set here.
            </p>
          )}
          <form action={changeTier} className="mt-3 flex items-end gap-3">
            {userId}
            <label className="text-sm">
              Tier
              <select name="tier" defaultValue={trainer.tier} className={input}>
                {Object.values(SubscriptionTier).map((tier) => (
                  <option key={tier} value={tier}>
                    {TIER_LABELS[tier]} ({TIER_QUOTAS[tier]} a month)
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className={button}>
              Change tier
            </button>
          </form>
          <form action={changeQuota} className="mt-3 flex items-end gap-3">
            {userId}
            <label className="text-sm">
              Monthly quota
              <input
                type="number"
                name="quota"
                min={0}
                max={MAX_MONTHLY_QUOTA}
                required
                // Remounts when the stored value changes, so a tier change shows through.
                key={trainer.quota}
                defaultValue={trainer.quota}
                className={input}
              />
            </label>
            <button type="submit" className={button}>
              Set quota
            </button>
          </form>
        </section>
      )}

      <section aria-labelledby="access-heading" className="mt-8">
        <h2 id="access-heading" className="font-semibold">
          Access
        </h2>
        {account.suspendedAt ? (
          <form action={unsuspend} className="mt-2">
            {userId}
            <p className="text-sm">
              Suspended on {account.suspendedAt.toISOString().slice(0, 10)}
              {account.suspendedReason && `: ${SUSPENSION_LABELS[account.suspendedReason]}`}
            </p>
            <button type="submit" className={`mt-2 ${button}`}>
              Lift suspension
            </button>
          </form>
        ) : account.role === "ADMIN" ? (
          <p className="mt-2 text-sm">Remove the admin role before suspending this account.</p>
        ) : (
          <form action={suspend} className="mt-2 flex flex-wrap items-end gap-3">
            {userId}
            <label className="text-sm">
              Reason
              <select name="reason" required defaultValue="" className={input}>
                <option value="" disabled>
                  Choose one
                </option>
                {Object.values(SuspensionReason).map((reason) => (
                  <option key={reason} value={reason}>
                    {SUSPENSION_LABELS[reason]}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="rounded-lg bg-red-700 px-4 py-2 text-white">
              Suspend
            </button>
          </form>
        )}

        {account.canBecomeAdmin && (
          <form action={makeAdmin} className="mt-4">
            {userId}
            <button type="submit" className="text-sm underline">
              Make this account an admin
            </button>
          </form>
        )}
        {account.role === "ADMIN" && account.id !== admin.id && (
          <form action={removeAdmin} className="mt-4">
            {userId}
            <button type="submit" className="text-sm text-red-700 underline">
              Remove the admin role
            </button>
          </form>
        )}
      </section>

      {account.role !== "ADMIN" && (
        <section aria-labelledby="erase-heading" className="mt-8">
          <h2 id="erase-heading" className="font-semibold">
            Delete account
          </h2>
          <p className="mt-1 text-sm">
            For a request from someone who cannot sign in. It removes their data for good
            {trainer && ", including their clients' plans and conversations"}.
          </p>
          <form action={eraseAccount} className="mt-3 flex flex-wrap items-end gap-3">
            {userId}
            <label className="text-sm">
              Type {DELETE_CONFIRMATION} to confirm
              <input name="confirm" required autoComplete="off" className={input} />
            </label>
            <button type="submit" className="rounded-lg bg-red-700 px-4 py-2 text-white">
              Delete account and data
            </button>
          </form>
        </section>
      )}
    </AdminShell>
  );
}
