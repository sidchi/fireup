import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AreaShell } from "@/components/area-shell";
import { TrainerProfileForm } from "@/components/trainer-profile-form";
import { requireRole } from "@/lib/auth/server";
import { getPrisma } from "@/lib/db";
import { findTrainerProfile, newProfileValues } from "@/lib/trainer/profile";
import { timeZoneOptions } from "@/lib/trainer/time-zone";

import { saveProfile } from "../actions";

export const metadata: Metadata = { title: "Set up your profile" };

export default async function OnboardingPage() {
  const user = await requireRole("/trainer/onboarding", "TRAINER");
  const prisma = getPrisma();
  if (await findTrainerProfile(prisma, user.id)) redirect("/trainer/settings");

  const { timeZone } = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    select: { timeZone: true },
  });
  const values = newProfileValues({ name: user.name, timeZone });

  return (
    <AreaShell title="Set up your profile" userName={user.name}>
      <p className="mb-6">Clients will see your business name, tagline and colour.</p>
      <TrainerProfileForm
        action={saveProfile}
        initialValues={values}
        timeZones={timeZoneOptions(values.timeZone)}
        submitLabel="Finish setup"
        detectTimeZone={timeZone === "UTC"}
      />
    </AreaShell>
  );
}
