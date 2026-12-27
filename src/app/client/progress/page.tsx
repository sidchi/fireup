import type { Metadata } from "next";
import Link from "next/link";

import { AdherenceSummary } from "@/components/adherence-summary";
import { AreaShell } from "@/components/area-shell";
import { LibraryForm } from "@/components/library-form";
import { MeasurementHistory } from "@/components/measurement-history";
import { requireRole } from "@/lib/auth/server";
import { getPrisma } from "@/lib/db";
import { MEASUREMENT_FIELDS } from "@/lib/progress/measurement-forms";
import { listSeries } from "@/lib/progress/measurements";
import { getAdherence } from "@/lib/progress/queries";
import { toLocal } from "@/lib/schedule/local-time";

import { logMeasurements, removeMeasurement } from "./actions";

export const metadata: Metadata = { title: "Your progress" };

export default async function ClientProgressPage() {
  const user = await requireRole("/client/progress", "CLIENT");
  const prisma = getPrisma();
  const actor = { role: "CLIENT", userId: user.id } as const;
  const { timeZone, clientProfiles } = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    select: {
      timeZone: true,
      clientProfiles: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true, trainer: { select: { businessName: true } } },
      },
    },
  });
  const now = new Date();
  const [adherence, relationships] = await Promise.all([
    getAdherence(prisma, actor, { timeZone }, now),
    Promise.all(
      clientProfiles.map(async ({ id, trainer }) => ({
        id,
        trainer: trainer.businessName,
        series: await listSeries(prisma, actor, id),
      })),
    ),
  ]);
  const today = toLocal(now, timeZone).date;

  return (
    <AreaShell title="Your progress" userName={user.name}>
      <p>
        <Link href="/client" className="underline">
          Back to your plan
        </Link>
      </p>

      <section aria-labelledby="adherence-heading" className="mt-6">
        <h2 id="adherence-heading" className="text-xl font-semibold">
          Sessions
        </h2>
        <AdherenceSummary adherence={adherence} />
      </section>

      {relationships.map(({ id, trainer, series }) => (
        <section key={id} aria-label={`Measurements with ${trainer}`} className="mt-8">
          <h2 className="text-xl font-semibold">Measurements</h2>
          <p className="text-sm text-neutral-600">Shared with {trainer}.</p>
          <MeasurementHistory series={series} viewer="CLIENT" action={removeMeasurement} />
          <h3 className="mt-6 font-semibold">Log measurements</h3>
          <LibraryForm
            action={logMeasurements}
            fields={MEASUREMENT_FIELDS}
            label={`Log measurements for ${trainer}`}
            submitLabel="Save"
            id={id}
            initialValues={{ date: today }}
          />
        </section>
      ))}
    </AreaShell>
  );
}
