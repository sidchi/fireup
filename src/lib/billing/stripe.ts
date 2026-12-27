/**
 * Stripe over its REST API, in test mode only. No SDK: four calls, the same shape as the
 * other provider adapters.
 */
import { BillingError, type BillingProvider, type SubscriptionSnapshot } from "./provider";

const API = "https://api.stripe.com/v1";
/** Pinned, so an account upgrade cannot change the shape of what is read. */
export const STRIPE_VERSION = "2025-03-31.basil";
const TIMEOUT_MS = 10_000;

export type StripeConfig = { secretKey: string; priceId: string };

type StripeSubscription = {
  id: string;
  status: string;
  created: number;
  cancel_at_period_end?: boolean;
  cancel_at?: number | null;
  items: { data: { price: { id: string }; current_period_end?: number }[] };
};

export function toSnapshot(subscription: StripeSubscription): SubscriptionSnapshot {
  const { id, status, created, items } = subscription;
  const cancelAt = subscription.cancel_at ?? null;
  // Since "basil" the billing period belongs to each item.
  const periodEnd = cancelAt ?? items.data[0]?.current_period_end ?? null;
  return {
    id,
    status,
    priceIds: items.data.map((item) => item.price.id),
    cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end) || cancelAt !== null,
    currentPeriodEnd: periodEnd === null ? null : new Date(periodEnd * 1000),
    createdAt: new Date(created * 1000),
  };
}

export function createStripeProvider(
  { secretKey, priceId }: StripeConfig,
  fetcher: typeof fetch = fetch,
): BillingProvider {
  async function call<T>(
    path: string,
    form?: Record<string, string>,
    idempotencyKey?: string,
  ): Promise<T> {
    let response: Response;
    try {
      response = await fetcher(`${API}${path}`, {
        method: form ? "POST" : "GET",
        headers: {
          Authorization: `Bearer ${secretKey}`,
          "Stripe-Version": STRIPE_VERSION,
          ...(idempotencyKey && { "Idempotency-Key": idempotencyKey }),
        },
        body: form && new URLSearchParams(form),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new BillingError("unreachable");
    }
    if (!response.ok) throw new BillingError(`http-${response.status}`);
    return (await response.json()) as T;
  }

  return {
    priceId,
    async createCustomer({ trainerId, email, idempotencyKey }) {
      const form = { "metadata[trainerId]": trainerId, ...(email && { email }) };
      return (await call<{ id: string }>("/customers", form, idempotencyKey)).id;
    },
    async createCheckout({ customerId, successUrl, cancelUrl, idempotencyKey }) {
      const form = {
        mode: "subscription",
        customer: customerId,
        "line_items[0][price]": priceId,
        "line_items[0][quantity]": "1",
        success_url: successUrl,
        cancel_url: cancelUrl,
      };
      return (await call<{ url: string }>("/checkout/sessions", form, idempotencyKey)).url;
    },
    async createPortal({ customerId, returnUrl }) {
      const form = { customer: customerId, return_url: returnUrl };
      return (await call<{ url: string }>("/billing_portal/sessions", form)).url;
    },
    async listSubscriptions(customerId) {
      // One page is plenty: a trainer has one subscription, plus any they have ended.
      const query = new URLSearchParams({ customer: customerId, status: "all", limit: "100" });
      const list = await call<{ data: StripeSubscription[] }>(`/subscriptions?${query}`);
      return list.data.map(toSnapshot);
    },
  };
}
