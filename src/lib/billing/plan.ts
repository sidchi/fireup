/** Which subscriptions pay for Pro. Pure, so the rules can be read and tested on their own. */
import type { SubscriptionSnapshot } from "./provider";

/**
 * `past_due` keeps Pro: Stripe is still retrying the card, and stopping a trainer's plans over
 * one declined payment would punish their clients. When retries run out it becomes `canceled`
 * or `unpaid`, and Pro ends.
 */
const ENTITLED = new Set(["active", "trialing", "past_due"]);

export const isEntitled = (status: string | null) => status !== null && ENTITLED.has(status);

/**
 * The subscription that decides the plan: one that pays for Pro if there is one, else the
 * newest. A trainer who cancels and subscribes again has both, and events about the old one
 * must not take away the new one.
 */
export function currentSubscription(
  subscriptions: SubscriptionSnapshot[],
  priceId: string,
): SubscriptionSnapshot | null {
  const ranked = subscriptions
    .filter((subscription) => subscription.priceIds.includes(priceId))
    .sort(
      (a, b) =>
        Number(isEntitled(b.status)) - Number(isEntitled(a.status)) ||
        b.createdAt.getTime() - a.createdAt.getTime(),
    );
  return ranked[0] ?? null;
}
