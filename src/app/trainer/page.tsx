import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AreaShell } from "@/components/area-shell";
import { InstallPrompt } from "@/components/install-prompt";
import { PushSettings } from "@/components/push-settings";
import { requireRole } from "@/lib/auth/server";
import { getPrisma } from "@/lib/db";
import { findUsage } from "@/lib/dispatch/quota";
import { countUnread } from "@/lib/inbox/conversations";
import { createPush } from "@/lib/push/sender";
import { describeHours } from "@/lib/trainer/business-hours";
import { findTrainerProfile } from "@/lib/trainer/profile";
import { SPECIALTY_LABELS } from "@/lib/trainer/profile-form";

export const metadata: Metadata = { title: "Trainer home" };

export default async function TrainerHomePage() {
  const user = await requireRole("/trainer", "TRAINER");
  const profile = await findTrainerProfile(getPrisma(), user.id);
  if (!profile) redirect("/trainer/onboarding");
  const unread = await countUnread(getPrisma(), profile.id);
  const { used, quota } = await findUsage(getPrisma(), profile.id, new Date());
  const push = createPush(process.env);

  return (
    <AreaShell title="Trainer home" userName={user.name}>
      <InstallPrompt />
      <section
        aria-label="Your profile"
        className="rounded-xl p-4 text-white"
        style={{ backgroundColor: profile.brandColor }}
      >
        <h2 className="text-xl font-semibold">{profile.businessName}</h2>
        {profile.tagline && <p>{profile.tagline}</p>}
        <p className="mt-2 text-sm">
          {SPECIALTY_LABELS[profile.specialty]} · {profile.user.timeZone}
        </p>
      </section>

      <p className="mt-4 text-sm">
        Plan messages this month: {used} of {quota}
        {used >= quota && ". The limit is reached, so no more plans will be sent this month."}{" "}
        <Link href="/trainer/billing" className="underline">
          Plan and billing
        </Link>
      </p>

      <h2 className="mt-6 font-semibold">Business hours</h2>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        {describeHours(profile.businessHours).map(({ day, text }) => (
          <div key={day} className="contents">
            <dt className="font-medium">{day}</dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>

      <p className="mt-6">
        <Link href="/trainer/inbox" className="underline">
          Inbox{unread > 0 && ` (${unread} unread)`}
        </Link>
      </p>
      <p className="mt-4">
        <Link href="/trainer/settings" className="underline">
          Edit profile
        </Link>
      </p>
      <p className="mt-4">
        <Link href="/trainer/library" className="underline">
          Content library
        </Link>
      </p>
      <p className="mt-4">
        <Link href="/trainer/calendar" className="underline">
          Calendar
        </Link>
      </p>
      <p className="mt-4">
        <Link href="/trainer/clients" className="underline">
          Clients and invites
        </Link>
      </p>
      {push && <PushSettings publicKey={push.publicKey} about="a client writes" />}
    </AreaShell>
  );
}
