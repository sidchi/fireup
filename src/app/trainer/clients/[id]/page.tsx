import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AreaShell } from "@/components/area-shell";
import { LibraryForm } from "@/components/library-form";
import { getPrisma } from "@/lib/db";
import { PLAN_FIELDS } from "@/lib/plan/forms";
import { findClientWithPlans } from "@/lib/plan/plans";
import { requireTrainerProfile } from "@/lib/trainer/require-profile";

import { submitPlan } from "../../plans/actions";

export const metadata: Metadata = { title: "Client plans" };

export default async function ClientPlansPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const profile = await requireTrainerProfile("/trainer/clients");
  const client = await findClientWithPlans(getPrisma(), profile.id, id);
  if (!client) notFound();

  return (
    <AreaShell title={`Plans for ${client.user.name}`} userName={profile.user.name}>
      <p>
        <Link href="/trainer/clients" className="underline">
          Back to clients
        </Link>
        {" · "}
        <Link href={`/trainer/calendar?client=${client.id}`} className="underline">
          Calendar for {client.user.name}
        </Link>
      </p>
      <ul aria-label="Plans" className="mt-4 divide-y divide-neutral-200">
        {client.plans.map((plan) => (
          <li key={plan.id} className="py-2">
            <Link href={`/trainer/plans/${plan.id}`} className="font-medium underline">
              {plan.title}
            </Link>
            <p className="text-sm text-neutral-600">Sessions: {plan._count.sessions}</p>
          </li>
        ))}
      </ul>
      {client.plans.length === 0 && <p className="text-sm">No plans yet.</p>}

      <h2 className="mt-8 font-semibold">New plan</h2>
      <LibraryForm
        action={submitPlan}
        fields={PLAN_FIELDS}
        label="New plan"
        submitLabel="Create plan"
        id={client.id}
      />
    </AreaShell>
  );
}
