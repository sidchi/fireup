"use server";

import { notFound, redirect } from "next/navigation";

import { createBilling } from "@/lib/billing/create";
import { type SimulatorAction, SIMULATOR_WEBHOOK_SECRET } from "@/lib/billing/simulator";
import { receiveStripeWebhook, signPayload } from "@/lib/billing/webhook";
import { getPrisma } from "@/lib/db";
import { appOrigin } from "@/lib/origin";
import { requireTrainerProfile } from "@/lib/trainer/require-profile";

const ACTIONS: SimulatorAction[] = ["pay", "fail-payment", "cancel"];

/** Does what Stripe would: changes its records, then tells the app with a signed event. */
export async function simulate(data: FormData) {
  const profile = await requireTrainerProfile("/trainer/billing");
  const billing = createBilling(process.env);
  if (!billing?.simulator) notFound();
  const action = ACTIONS.find((candidate) => candidate === data.get("action"));
  const account = await getPrisma().billingAccount.findUnique({
    where: { trainerId: profile.id },
  });
  if (!action || !account) notFound();

  const type = await billing.simulator.act(account.customerId, action);
  const body = JSON.stringify({ type, data: { object: { customer: account.customerId } } });
  const request = new Request(`${appOrigin(process.env)}/api/webhooks/stripe`, {
    method: "POST",
    headers: { "stripe-signature": signPayload(SIMULATOR_WEBHOOK_SECRET, body) },
    body,
  });
  const webhook = { provider: billing.provider, secret: SIMULATOR_WEBHOOK_SECRET };
  const response = await receiveStripeWebhook(getPrisma(), webhook, request);
  redirect(response.ok ? "/trainer/billing" : "/trainer/billing?result=error");
}
