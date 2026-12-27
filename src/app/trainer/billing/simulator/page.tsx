import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AreaShell } from "@/components/area-shell";
import { requireRole } from "@/lib/auth/server";
import { createBilling } from "@/lib/billing/create";

import { simulate } from "./actions";

export const metadata: Metadata = { title: "Simulated payments" };

/** Stands in for Stripe's checkout and portal. It does not exist where Stripe is configured. */
export default async function BillingSimulatorPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const user = await requireRole("/trainer/billing", "TRAINER");
  if (!createBilling(process.env)?.simulator) notFound();
  const portal = (await searchParams).page === "portal";
  const actions = portal
    ? ([
        ["pay", "Pay with test card"],
        ["fail-payment", "Fail the next payment"],
        ["cancel", "Cancel subscription"],
      ] as const)
    : ([["pay", "Pay with test card"]] as const);

  return (
    <AreaShell title="Simulated payments" userName={user.name}>
      <p>This is a stand-in for Stripe. No card is needed and no money moves.</p>
      <div className="mt-6 flex flex-wrap gap-3">
        {actions.map(([action, label]) => (
          <form key={action} action={simulate}>
            <input type="hidden" name="action" value={action} />
            <button type="submit" className="rounded-lg border px-4 py-2 font-medium">
              {label}
            </button>
          </form>
        ))}
      </div>
      <p className="mt-6">
        <Link href="/trainer/billing" className="underline">
          Back without changing anything
        </Link>
      </p>
    </AreaShell>
  );
}
