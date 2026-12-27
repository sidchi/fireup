/** What fireup needs from a payment provider. Stripe in production, a simulator in development. */

export type SubscriptionSnapshot = {
  id: string;
  status: string;
  /** Ids of the prices subscribed to, to tell a Pro subscription from anything else. */
  priceIds: string[];
  /** Cancelled, but paid up until `currentPeriodEnd`. */
  cancelAtPeriodEnd: boolean;
  currentPeriodEnd: Date | null;
  createdAt: Date;
};

export type CheckoutRequest = {
  customerId: string;
  successUrl: string;
  cancelUrl: string;
  /** The same key returns the same checkout page, which can only be paid once. */
  idempotencyKey: string;
};

export type BillingProvider = {
  /** The price that makes a trainer Pro. */
  priceId: string;
  createCustomer(input: {
    trainerId: string;
    email: string | null;
    idempotencyKey: string;
  }): Promise<string>;
  /** A page where the card is entered. Card details never reach fireup. */
  createCheckout(input: CheckoutRequest): Promise<string>;
  /** A page where the card is changed or the subscription cancelled. */
  createPortal(input: { customerId: string; returnUrl: string }): Promise<string>;
  /** Every subscription the customer has had, ended ones included. */
  listSubscriptions(customerId: string): Promise<SubscriptionSnapshot[]>;
};

/** A short machine code only: a provider's message can quote an email address. */
export class BillingError extends Error {
  override name = "BillingError";
  constructor(readonly code: string) {
    super(`billing request failed: ${code}`);
  }
}
