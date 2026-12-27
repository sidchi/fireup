import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AdherenceSummary } from "@/components/adherence-summary";
import { AreaShell } from "@/components/area-shell";
import { LibraryForm } from "@/components/library-form";
import { MeasurementHistory } from "@/components/measurement-history";
import { getPrisma } from "@/lib/db";
import { MEASUREMENT_FIELDS } from "@/lib/progress/measurement-forms";
import { listSeries } from "@/lib/progress/measurements";
import { getAdherence } from "@/lib/progress/queries";
import { toLocal } from "@/lib/schedule/local-time";
import { requireTrainerProfile } from "@/lib/trainer/require-profile";

import { logMeasurements, removeMeasurement } from "./actions";

export const metadata: Metadata = { title: "Client progress" };

export default async function ClientDashboardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const profile = await requireTrainerProfile("/trainer/clients");
  const prisma = getPrisma();
  const client = await prisma.clientProfile.findUnique({
    where: { id, trainerId: profile.id },
    select: { user: { select: { name: true, timeZone: true } } },
  });
  if (!client) notFound();
  const { name, timeZone } = client.user;
  const actor = { role: "TRAINER", trainerId: profile.id } as const;
  const now = new Date();
  const [adherence, series] = await Promise.all([
    getAdherence(prisma, actor, { timeZone, clientProfileId: id }, now),
    listSeries(prisma, actor, id),
  ]);

  return (
    <AreaShell title={`Progress of ${name}`} userName={profile.user.name}>
      <p>
        <Link href="/trainer/clients" className="underline">
          Back to clients
        </Link>
        {" · "}
        <Link href={`/trainer/clients/${id}`} className="underline">
          Plans for {name}
        </Link>
      </p>
      <p className="mt-2 text-sm text-neutral-600">
        Days are counted where they are, in {timeZone}.
      </p>

      <section aria-labelledby="adherence-heading" className="mt-6">
        <h2 id="adherence-heading" className="text-xl font-semibold">
          Sessions
        </h2>
        <AdherenceSummary adherence={adherence} />
      </section>

      <section aria-labelledby="measurements-heading" className="mt-8">
        <h2 id="measurements-heading" className="text-xl font-semibold">
          Measurements
        </h2>
        <MeasurementHistory series={series} viewer="TRAINER" action={removeMeasurement} />
        <h3 className="mt-6 font-semibold">Log measurements</h3>
        <LibraryForm
          action={logMeasurements}
          fields={MEASUREMENT_FIELDS}
          label="Log measurements"
          submitLabel="Save"
          id={id}
          initialValues={{ date: toLocal(now, timeZone).date }}
        />
      </section>
    </AreaShell>
  );
}
