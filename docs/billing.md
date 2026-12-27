# Billing

Two plans, differing in the monthly [plan message quota](dispatch.md#quotas): **Free** (500) and
**Pro** (5000). Pro is a Stripe subscription. **Test mode only**: a live secret key is refused and
live events are ignored.

## How it works

```mermaid
sequenceDiagram
  participant T as Trainer
  participant F as fireup
  participant S as Stripe
  T->>F: Upgrade to Pro
  F->>S: create customer (once), checkout session
  F-->>T: redirect to Stripe
  T->>S: pays
  S->>F: signed webhook ("something changed")
  F->>S: list this customer's subscriptions
  F->>F: update BillingAccount, tier and quota in one transaction
```

- **Card details never reach fireup.** Checkout and the billing portal are Stripe's pages. We
  store a customer id, a subscription id, its status and its renewal date.
- **Nothing is taken from the browser.** Who pays is the session and the price is server
  configuration. Returning from checkout grants nothing; it only prompts a fetch.
- **Events are hints.** The webhook reads the customer id and fetches their current
  subscriptions, so duplicate and out-of-order events end the same way. A fetch that started
  earlier never overwrites one that started later.
- **A failed sync answers 500**, so Stripe retries. Opening the page after checkout also syncs.

| Stripe status                              | Plan |
| ------------------------------------------ | ---- |
| `active`, `trialing`, `past_due`           | Pro  |
| `canceled`, `unpaid`, `paused`, incomplete | Free |

A cancellation at the end of the period stays `active` until then, so Pro lasts as long as it was
paid for.

## Admin overrides

The tier changes only when entitlement changes (paying starts or stops). A renewal does not reset
a quota an [admin](admin.md#tiers-and-quotas) raised, and a trainer an admin made Pro for free
stays Pro. Paying and then cancelling ends on Free, whatever was set before.

## Simulator

With no Stripe variables, development (and end-to-end tests) use a simulator: the checkout and
portal are a page at `/trainer/billing/simulator`, state is kept in `.billing/`, and it reports
changes through the same signed webhook handler. A deployment never simulates: unconfigured, the
page says payments are not set up.

## Set-up

1. In Stripe **test mode**, create a product with a recurring price. Set `STRIPE_PRICE_ID_PRO`.
2. Set `STRIPE_SECRET_KEY` (`sk_test_…`, or a restricted `rk_test_…` key that can write
   customers, checkout sessions and portal sessions and read subscriptions).
3. Add a webhook endpoint at `<origin>/api/webhooks/stripe` for `checkout.session.completed`,
   `customer.subscription.created`, `.updated`, `.deleted`, `.paused`, `.resumed`, `invoice.paid`
   and `invoice.payment_failed`. Set `STRIPE_WEBHOOK_SECRET`.
4. Turn on the customer portal, and "limit customers to one subscription" in the checkout
   settings.

## Limitations

- The price is shown by Stripe's checkout, not on the plans table.
- Two checkouts opened in different hours could both be paid; the Stripe setting above prevents it.
- If events are lost for longer than Stripe retries (three days), the copy stays old until the
  trainer presses Upgrade, which checks first. There is no scheduled reconciliation.
- Fetch order is compared by each server's clock.
- An `unpaid` or `paused` subscription is on Free and can be upgraded again, which starts a second
  one. End the old one in Stripe.
- Suspending a trainer does not stop their subscription being billed.
- Deleting an account must cancel its subscription; that comes with account deletion (roadmap
  item 19).
