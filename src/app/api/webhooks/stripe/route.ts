import { createBilling } from "@/lib/billing/create";
import { receiveStripeWebhook } from "@/lib/billing/webhook";
import { getPrisma } from "@/lib/db";

export const POST = (request: Request) => {
  const billing = createBilling(process.env);
  const webhook = billing?.webhookSecret
    ? { provider: billing.provider, secret: billing.webhookSecret }
    : null;
  return receiveStripeWebhook(getPrisma(), webhook, request);
};
