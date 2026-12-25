import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AreaShell } from "@/components/area-shell";
import { TrainerProfileForm } from "@/components/trainer-profile-form";
import { requireRole } from "@/lib/auth/server";
import { getPrisma } from "@/lib/db";
import { findTrainerProfile, storedProfileValues } from "@/lib/trainer/profile";
import { timeZoneOptions } from "@/lib/trainer/time-zone";

import { saveProfile } from "../actions";

export const metadata: Metadata = { title: "Profile settings" };

export default async function ProfileSettingsPage() {
  const user = await requireRole("/trainer/settings", "TRAINER");
  const profile = await findTrainerProfile(getPrisma(), user.id);
  if (!profile) redirect("/trainer/onboarding");
  const values = storedProfileValues(profile);

  return (
    <AreaShell title="Profile settings" userName={user.name}>
      <p className="mb-6">
        <Link href="/trainer" className="underline">
          Back to trainer home
        </Link>
      </p>
      <TrainerProfileForm
        action={saveProfile}
        initialValues={values}
        timeZones={timeZoneOptions(values.timeZone)}
        submitLabel="Save changes"
      />
    </AreaShell>
  );
}
