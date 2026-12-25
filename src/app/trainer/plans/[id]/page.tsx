import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AreaShell } from "@/components/area-shell";
import { DeleteButton } from "@/components/delete-button";
import { LibraryForm } from "@/components/library-form";
import { getPrisma } from "@/lib/db";
import { listTemplates } from "@/lib/library/templates";
import { sessionFields } from "@/lib/plan/forms";
import { findPlan } from "@/lib/plan/plans";
import { requireTrainerProfile } from "@/lib/trainer/require-profile";

import { removePlan, submitSession } from "../actions";

export const metadata: Metadata = { title: "Plan" };

export default async function PlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const profile = await requireTrainerProfile("/trainer/clients");
  const prisma = getPrisma();
  const plan = await findPlan(prisma, profile.id, id);
  if (!plan) notFound();
  const templates = await listTemplates(prisma, profile.id);

  return (
    <AreaShell title={plan.title} userName={profile.user.name}>
      <p>
        <Link href={`/trainer/clients/${plan.clientProfile.id}`} className="underline">
          Plans for {plan.clientProfile.user.name}
        </Link>
      </p>
      {plan.notes && <p className="mt-2 whitespace-pre-line">{plan.notes}</p>}

      <ul aria-label="Sessions" className="mt-4 divide-y divide-neutral-200">
        {plan.sessions.map((session) => (
          <li key={session.id} className="py-2">
            <Link href={`/trainer/sessions/${session.id}`} className="font-medium underline">
              {session.title}
            </Link>
            <p className="text-sm text-neutral-600">
              Items: {session._count.items} · Files: {session._count.attachments}
            </p>
          </li>
        ))}
      </ul>
      {plan.sessions.length === 0 && <p className="text-sm">No sessions yet.</p>}

      <h2 className="mt-8 font-semibold">New session</h2>
      <LibraryForm
        action={submitSession}
        fields={sessionFields(templates)}
        label="New session"
        submitLabel="Create session"
        id={plan.id}
      />
      <DeleteButton action={removePlan} id={plan.id} label="Delete plan" />
    </AreaShell>
  );
}
