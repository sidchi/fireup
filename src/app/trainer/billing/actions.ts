"use server";

import { redirect } from "next/navigation";

import { type BillingRedirect, openPortal, startUpgrade } from "@/lib/billing/checkout";
import { createBilling } from "@/lib/billing/create";
import type { BillingProvider } from "@/lib/billing/provider";
import { getPrisma } from "@/lib/db";
import { appOrigin } from "@/lib/origin";
import { requireTrainerProfile } from "@/lib/trainer/require-profile";

/** Takes nothing from the form: who pays is the session, what for is the server's price. */
async function leaveFor(
  destination: (provider: BillingProvider, trainerId: string) => Promise<BillingRedirect>,
): Promise<never> {
  const profile = await requireTrainerProfile("/trainer/billing");
  const billing = createBilling(process.env);
  if (!billing) redirect("/trainer/billing?result=unavailable");
  let result: BillingRedirect | "error";
  try {
    result = await destination(billing.provider, profile.id);
  } catch (error) {
    console.error(`[billing] could not reach the provider (${(error as Error).name})`);
    result = "error";
  }
  // Outside the try: `redirect` works by throwing.
  redirect(typeof result === "string" ? `/trainer/billing?result=${result}` : result.url);
}

export async function upgrade() {
  await leaveFor((provider, trainerId) =>
    startUpgrade(getPrisma(), provider, trainerId, appOrigin(process.env)),
  );
}

export async function manage() {
  await leaveFor((provider, trainerId) =>
    openPortal(getPrisma(), provider, trainerId, appOrigin(process.env)),
  );
}
