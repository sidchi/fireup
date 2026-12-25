import type { Metadata } from "next";

import { ClaimForm } from "@/components/claim-form";
import { app } from "@/lib/app";
import { getPrisma } from "@/lib/db";
import { findOpenInvite } from "@/lib/invite/invites";
import { consentWording } from "@/lib/invite/policy";
import { timeZoneOptions } from "@/lib/trainer/time-zone";

import { acceptInvite } from "./actions";

export const metadata: Metadata = { title: "Your invite", robots: { index: false } };
export const dynamic = "force-dynamic";

/** Public: the token in the address is what grants access. */
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await findOpenInvite(getPrisma(), token);

  return (
    <main className="mx-auto max-w-sm px-6 py-12">
      <p className="text-brand text-lg font-bold">{app.name}</p>
      {invite ? (
        <>
          <h1 className="mt-4 text-3xl font-bold tracking-tight">
            Join {invite.trainer.businessName}
          </h1>
          <ClaimForm
            action={acceptInvite.bind(null, token)}
            initialValues={{
              name: invite.name ?? "",
              email: invite.email ?? "",
              phone: invite.phone ?? "",
              timeZone: "UTC",
            }}
            timeZones={timeZoneOptions("UTC")}
            consent={{
              EMAIL: consentWording("EMAIL", invite.trainer.businessName),
              WHATSAPP: consentWording("WHATSAPP", invite.trainer.businessName),
            }}
          />
        </>
      ) : (
        <>
          <h1 className="mt-4 text-3xl font-bold tracking-tight">This invite no longer works</h1>
          <p className="mt-3 text-neutral-700">
            It may have been used, withdrawn or expired. Ask your trainer or dietitian for a new
            one.
          </p>
        </>
      )}
    </main>
  );
}
