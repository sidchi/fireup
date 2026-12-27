/**
 * A stand-in for Stripe in development and end-to-end tests. Customers and subscriptions are
 * JSON files; its checkout and portal are a page of this app. No money, no network.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { BillingProvider, SubscriptionSnapshot } from "./provider";

export const SIMULATOR_PRICE_ID = "price_sim_pro";
/** Signs the simulator's own events. It is only ever checked inside the simulator. */
export const SIMULATOR_WEBHOOK_SECRET = "whsec_simulator";
export const SIMULATOR_PATH = "/trainer/billing/simulator";

export type SimulatorAction = "pay" | "fail-payment" | "cancel";

type Stored = Omit<SubscriptionSnapshot, "currentPeriodEnd" | "createdAt"> & {
  currentPeriodEnd: string;
  createdAt: string;
};

const PERIOD_MS = 30 * 24 * 60 * 60 * 1000;

export function createBillingSimulator(dir: string) {
  const file = (customerId: string) => {
    // The id becomes a file name.
    if (!/^cus_sim_\w+$/.test(customerId)) throw new Error("not a simulated customer");
    return path.join(dir, `${customerId}.json`);
  };
  const read = async (customerId: string): Promise<Stored[]> => {
    try {
      return JSON.parse(await readFile(file(customerId), "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  };
  const write = async (customerId: string, subscriptions: Stored[]) => {
    await mkdir(dir, { recursive: true });
    await writeFile(file(customerId), JSON.stringify(subscriptions));
  };

  const provider: BillingProvider = {
    priceId: SIMULATOR_PRICE_ID,
    createCustomer: async ({ trainerId }) => `cus_sim_${trainerId}`,
    createCheckout: async () => `${SIMULATOR_PATH}?page=checkout`,
    createPortal: async () => `${SIMULATOR_PATH}?page=portal`,
    listSubscriptions: async (customerId) =>
      (await read(customerId)).map((stored) => ({
        ...stored,
        currentPeriodEnd: new Date(stored.currentPeriodEnd),
        createdAt: new Date(stored.createdAt),
      })),
  };

  /** What a person would do on Stripe's pages. Returns the event type Stripe would send. */
  async function act(customerId: string, action: SimulatorAction, now: Date = new Date()) {
    const subscriptions = await read(customerId);
    const live = subscriptions.find((s) => s.status !== "canceled");
    if (action === "pay") {
      if (live) {
        live.status = "active";
        live.cancelAtPeriodEnd = false;
      } else {
        subscriptions.push({
          id: `sub_sim_${subscriptions.length + 1}`,
          status: "active",
          priceIds: [SIMULATOR_PRICE_ID],
          cancelAtPeriodEnd: false,
          currentPeriodEnd: new Date(now.getTime() + PERIOD_MS).toISOString(),
          createdAt: now.toISOString(),
        });
      }
    } else if (live) {
      // Cancelling here ends it at once, to show the way back to Free.
      live.status = action === "cancel" ? "canceled" : "past_due";
    }
    await write(customerId, subscriptions);
    if (action === "fail-payment") return "invoice.payment_failed";
    return action === "cancel" ? "customer.subscription.deleted" : "customer.subscription.updated";
  }

  return { provider, act };
}
