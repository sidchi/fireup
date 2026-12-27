import { createBillingSimulator, SIMULATOR_WEBHOOK_SECRET } from "./simulator";
import { createStripeProvider } from "./stripe";
import type { BillingProvider } from "./provider";

export const DEFAULT_SIMULATOR_DIR = ".billing";

export type Billing = {
  provider: BillingProvider;
  /** Null until it is set: events are then refused and retried. */
  webhookSecret: string | null;
  /** Set only when nothing real is behind it. */
  simulator: ReturnType<typeof createBillingSimulator> | null;
};

/** Live keys are refused: this code has only ever been meant to move test money. */
const TEST_KEY = /^(sk|rk)_test_/;

/**
 * Stripe when configured with a test key, else the simulator in development, else nothing:
 * a deployment never pretends to take payment.
 */
export function createBilling(env: Record<string, string | undefined>): Billing | null {
  const { STRIPE_SECRET_KEY: secretKey, STRIPE_PRICE_ID_PRO: priceId } = env;
  if (secretKey || priceId) {
    if (!secretKey || !priceId || !TEST_KEY.test(secretKey)) return null;
    return {
      provider: createStripeProvider({ secretKey, priceId }),
      webhookSecret: env.STRIPE_WEBHOOK_SECRET || null,
      simulator: null,
    };
  }
  const dir = env.BILLING_SIMULATOR_DIR;
  if (env.VERCEL || !(dir || env.NODE_ENV !== "production")) return null;
  const simulator = createBillingSimulator(dir || DEFAULT_SIMULATOR_DIR);
  return { provider: simulator.provider, webhookSecret: SIMULATOR_WEBHOOK_SECRET, simulator };
}
