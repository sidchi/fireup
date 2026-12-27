import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { listAudit } from "@/lib/admin/audit";

import { createPair } from "../../test/factories";
import { createTestDatabase, type TestDatabase } from "../../test/db";
import { CHECKOUT_LIMIT, openPortal, startUpgrade } from "./checkout";
import { createBilling } from "./create";
import { currentSubscription, isEntitled } from "./plan";
import type { BillingProvider, SubscriptionSnapshot } from "./provider";
import { createBillingSimulator } from "./simulator";
import { createStripeProvider, toSnapshot } from "./stripe";
import { syncCustomer } from "./sync";
import { receiveStripeWebhook, signPayload, verifySignature } from "./webhook";

const NOW = new Date("2026-12-27T12:00:00Z");
const later = (ms: number) => new Date(NOW.getTime() + ms);
const ORIGIN = "https://fireup.example.com";

const subscription = (overrides: Partial<SubscriptionSnapshot> = {}): SubscriptionSnapshot => ({
  id: "sub_1",
  status: "active",
  priceIds: ["price_pro"],
  cancelAtPeriodEnd: false,
  currentPeriodEnd: later(30 * 86_400_000),
  createdAt: NOW,
  ...overrides,
});

/** A provider whose answers the test sets. */
function fakeProvider() {
  let subscriptions: SubscriptionSnapshot[] = [];
  return {
    priceId: "price_pro",
    set: (...next: SubscriptionSnapshot[]) => {
      subscriptions = next;
    },
    createCustomer: vi.fn(async ({ trainerId }: { trainerId: string }) => `cus_${trainerId}`),
    createCheckout: vi.fn(async () => "https://checkout.example.com"),
    createPortal: vi.fn(async () => "https://portal.example.com"),
    listSubscriptions: vi.fn(async () => subscriptions),
  } satisfies BillingProvider & { set: unknown };
}

describe("which subscription counts", () => {
  it.each(["active", "trialing", "past_due"])("%s pays for Pro", (status) => {
    expect(isEntitled(status)).toBe(true);
  });

  it.each(["canceled", "unpaid", "paused", "incomplete", "incomplete_expired", null])(
    "%s does not",
    (status) => {
      expect(isEntitled(status)).toBe(false);
    },
  );

  it("prefers a paying subscription to a newer ended one, and ignores other products", () => {
    const paying = subscription({ id: "paying", createdAt: later(-1000) });
    const ended = subscription({ id: "ended", status: "canceled" });
    const other = subscription({ id: "other", priceIds: ["price_mug"] });
    expect(currentSubscription([ended, other, paying], "price_pro")?.id).toBe("paying");
    expect(currentSubscription([other], "price_pro")).toBeNull();
  });
});

describe("plans and billing", () => {
  let db: TestDatabase;
  let trainerId: string;
  let provider: ReturnType<typeof fakeProvider>;

  beforeEach(async () => {
    db = await createTestDatabase();
    trainerId = (await createPair(db.prisma)).trainer.id;
    provider = fakeProvider();
  });
  afterEach(() => db.dispose());

  const trainer = () =>
    db.prisma.trainerProfile.findUniqueOrThrow({
      where: { id: trainerId },
      select: { subscriptionTier: true, monthlyMessageQuota: true },
    });
  const upgrade = () => startUpgrade(db.prisma, provider, trainerId, ORIGIN, NOW);
  const sync = (at = NOW) => syncCustomer(db.prisma, provider, `cus_${trainerId}`, () => at);

  it("opens one checkout page for two clicks, and grants nothing until paid", async () => {
    expect(await upgrade()).toEqual({ url: "https://checkout.example.com" });
    await upgrade();

    expect(provider.createCustomer).toHaveBeenCalledTimes(1);
    const calls = provider.createCheckout.mock.calls as unknown as [{ idempotencyKey: string }][];
    expect(calls[0]![0]).toEqual(calls[1]![0]);
    expect(calls[0]![0]).toMatchObject({
      successUrl: `${ORIGIN}/trainer/billing?checkout=success`,
    });
    expect(await trainer()).toEqual({ subscriptionTier: "FREE", monthlyMessageQuota: 500 });
  });

  it("sends a paying trainer to the portal, even before any webhook", async () => {
    await upgrade();
    provider.set(subscription());

    expect(await upgrade()).toEqual({ url: "https://portal.example.com" });
    expect(provider.createCheckout).toHaveBeenCalledTimes(1);
    expect((await trainer()).subscriptionTier).toBe("PRO");
  });

  it("limits attempts", async () => {
    for (let i = 0; i < CHECKOUT_LIMIT.limit; i += 1) await upgrade();
    expect(await upgrade()).toBe("limit");
  });

  it("has no portal for someone who never subscribed", async () => {
    expect(await openPortal(db.prisma, provider, trainerId, ORIGIN)).toBe("not-found");
  });

  it("moves to Pro and back, recording each change once", async () => {
    await upgrade();
    provider.set(subscription());
    await sync();
    await sync(later(1000));
    expect(await trainer()).toEqual({ subscriptionTier: "PRO", monthlyMessageQuota: 5000 });

    provider.set(subscription({ status: "canceled" }));
    await sync(later(2000));
    expect(await trainer()).toEqual({ subscriptionTier: "FREE", monthlyMessageQuota: 500 });

    const { events } = await listAudit(db.prisma);
    expect(events.map((e) => [e.actorName, e.detail])).toEqual([
      ["Billing", "PRO -> FREE"],
      ["Billing", "FREE -> PRO"],
    ]);
  });

  it("leaves an admin's quota alone while entitlement does not change", async () => {
    await upgrade();
    provider.set(subscription());
    await sync();
    await db.prisma.trainerProfile.update({
      where: { id: trainerId },
      data: { monthlyMessageQuota: 9000 },
    });

    provider.set(subscription({ status: "past_due" }));
    await sync(later(1000));

    expect((await trainer()).monthlyMessageQuota).toBe(9000);
  });

  it("does not take away a Pro tier an admin gave to someone who never paid", async () => {
    await upgrade();
    await db.prisma.trainerProfile.update({
      where: { id: trainerId },
      data: { subscriptionTier: "PRO", monthlyMessageQuota: 5000 },
    });
    provider.set(subscription({ status: "incomplete_expired" }));
    await sync(later(1000));

    expect((await trainer()).subscriptionTier).toBe("PRO");
  });

  it("does not let a slower, older fetch overwrite a newer one", async () => {
    await upgrade();
    provider.set(subscription());
    await sync(later(5000));

    provider.set(subscription({ status: "incomplete" }));
    expect(await sync(later(1000))).toBe("stale");
    expect((await trainer()).subscriptionTier).toBe("PRO");
  });

  it("ignores customers it does not know", async () => {
    expect(await syncCustomer(db.prisma, provider, "cus_elsewhere")).toBe("unknown");
    expect(provider.listSubscriptions).not.toHaveBeenCalled();
  });

  describe("webhook", () => {
    const secret = "whsec_test_only";
    const event = (overrides: Record<string, unknown> = {}) =>
      JSON.stringify({
        type: "customer.subscription.updated",
        livemode: false,
        data: { object: { customer: `cus_${trainerId}` } },
        ...overrides,
      });
    const post = (body: string, signature = signPayload(secret, body, NOW)) =>
      receiveStripeWebhook(
        db.prisma,
        { provider, secret },
        new Request(`${ORIGIN}/api/webhooks/stripe`, {
          method: "POST",
          headers: { "stripe-signature": signature },
          body,
        }),
        () => NOW,
      );

    beforeEach(async () => {
      await upgrade();
      provider.listSubscriptions.mockClear();
      provider.set(subscription());
    });

    it("applies what the provider says, however often it is delivered", async () => {
      // The payload claims a cancellation; only the fetched state counts.
      const body = event({ type: "customer.subscription.deleted" });
      expect((await post(body)).status).toBe(200);
      expect((await post(body)).status).toBe(200);
      expect((await trainer()).subscriptionTier).toBe("PRO");
    });

    it("refuses a bad, stale or missing signature", async () => {
      const body = event();
      expect((await post(body, signPayload("whsec_other", body, NOW))).status).toBe(401);
      expect((await post(body, signPayload(secret, body, later(-600_000)))).status).toBe(401);
      expect((await post(body, "")).status).toBe(401);
      expect((await trainer()).subscriptionTier).toBe("FREE");
    });

    it("acknowledges live and unrelated events without acting", async () => {
      expect((await post(event({ livemode: true }))).status).toBe(200);
      expect((await post(event({ type: "charge.refunded" }))).status).toBe(200);
      expect(provider.listSubscriptions).not.toHaveBeenCalled();
    });

    it("asks to be retried when the provider cannot be reached", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      provider.listSubscriptions.mockRejectedValueOnce(new Error("down"));
      expect((await post(event())).status).toBe(500);
      log.mockRestore();
    });

    it("refuses when billing is not set up", async () => {
      const request = new Request(ORIGIN, { method: "POST", body: event() });
      expect((await receiveStripeWebhook(db.prisma, null, request)).status).toBe(503);
    });
  });
});

describe("signatures", () => {
  it("accepts any one of several, as while a secret is rolled", () => {
    const good = signPayload("s", "body", NOW);
    expect(verifySignature("s", `${good},v1=00`, "body", NOW)).toBe(true);
    expect(verifySignature("s", good, "changed", NOW)).toBe(false);
  });
});

describe("Stripe adapter", () => {
  const respond = (json: unknown, status = 200) =>
    vi.fn<typeof fetch>(async () => Response.json(json, { status }));
  const config = { secretKey: "sk_test_fake", priceId: "price_pro" };

  it("sends a form with the pinned version and an idempotency key", async () => {
    const fetcher = respond({ url: "https://checkout.example.com" });
    await createStripeProvider(config, fetcher).createCheckout({
      customerId: "cus_1",
      successUrl: `${ORIGIN}/ok`,
      cancelUrl: ORIGIN,
      idempotencyKey: "key-1",
    });

    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe("https://api.stripe.com/v1/checkout/sessions");
    expect(init?.headers).toMatchObject({
      "Idempotency-Key": "key-1",
      "Stripe-Version": "2025-03-31.basil",
    });
    expect((init?.body as URLSearchParams).get("line_items[0][price]")).toBe("price_pro");
  });

  it("reads the period from the item and a scheduled cancellation", () => {
    const stripe = {
      id: "sub_1",
      status: "active",
      created: 1000,
      items: { data: [{ price: { id: "price_pro" }, current_period_end: 2000 }] },
    };
    expect(toSnapshot(stripe)).toMatchObject({
      cancelAtPeriodEnd: false,
      currentPeriodEnd: new Date(2_000_000),
    });
    expect(toSnapshot({ ...stripe, cancel_at: 1500 })).toMatchObject({
      cancelAtPeriodEnd: true,
      currentPeriodEnd: new Date(1_500_000),
    });
  });

  it("reports a status code and nothing from the response", async () => {
    const fetcher = respond({ error: { message: "no such customer: a@example.com" } }, 400);
    const failure = createStripeProvider(config, fetcher).listSubscriptions("cus_1");
    await expect(failure).rejects.toThrow(/^billing request failed: http-400$/);
  });
});

describe("choosing a provider", () => {
  const stripe = { STRIPE_SECRET_KEY: "sk_test_fake", STRIPE_PRICE_ID_PRO: "price_pro" };

  it("uses Stripe only with a test key and a price", () => {
    expect(createBilling(stripe)?.simulator).toBeNull();
    expect(createBilling({ ...stripe, STRIPE_SECRET_KEY: "sk_live_fake" })).toBeNull();
    expect(createBilling({ STRIPE_SECRET_KEY: "sk_test_fake" })).toBeNull();
  });

  it("never simulates on a deployment", () => {
    expect(createBilling({ NODE_ENV: "development" })?.simulator).not.toBeNull();
    expect(createBilling({ NODE_ENV: "production" })).toBeNull();
    expect(createBilling({ VERCEL: "1", BILLING_SIMULATOR_DIR: "x" })).toBeNull();
  });
});

describe("simulator", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "billing-"));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("subscribes, fails a payment, cancels and subscribes again", async () => {
    const { provider, act } = createBillingSimulator(dir);
    const statuses = async () =>
      (await provider.listSubscriptions("cus_sim_a")).map((s) => s.status);

    await act("cus_sim_a", "pay", NOW);
    await act("cus_sim_a", "fail-payment", NOW);
    expect(await statuses()).toEqual(["past_due"]);
    await act("cus_sim_a", "cancel", NOW);
    await act("cus_sim_a", "pay", NOW);
    expect(await statuses()).toEqual(["canceled", "active"]);
  });

  it("does not let an id escape its folder", async () => {
    const { provider } = createBillingSimulator(dir);
    await expect(provider.listSubscriptions("../x")).rejects.toThrow();
  });
});
