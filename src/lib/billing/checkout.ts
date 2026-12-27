/** Starting and managing a subscription. */
import type { PrismaClient } from "@/generated/prisma/client";
import { consumeRateLimit } from "@/lib/rate-limit";

import type { BillingProvider } from "./provider";
import { syncCustomer } from "./sync";

/** Each attempt calls the provider, so they are counted. */
export const CHECKOUT_LIMIT = { limit: 10, windowMs: 60 * 60 * 1000 } as const;

export type BillingRedirect = { url: string } | "limit" | "not-found";

/** The trainer's customer id, made on first use. */
async function ensureCustomer(
  prisma: PrismaClient,
  provider: BillingProvider,
  trainerId: string,
  email: string | null,
): Promise<string> {
  const find = () =>
    prisma.billingAccount.findUnique({ where: { trainerId }, select: { customerId: true } });
  const existing = await find();
  if (existing) return existing.customerId;

  // The key makes two first clicks get one customer.
  const customerId = await provider.createCustomer({
    trainerId,
    email,
    idempotencyKey: `customer:${trainerId}`,
  });
  try {
    await prisma.billingAccount.create({ data: { trainerId, customerId } });
    return customerId;
  } catch (error) {
    if ((error as { code?: string }).code !== "P2002") throw error;
    const winner = await find();
    if (!winner) throw error;
    return winner.customerId;
  }
}

/**
 * Where to send a trainer who wants Pro. One who already pays is sent to manage it instead,
 * checked with the provider and not our copy, so nobody is charged twice.
 */
export async function startUpgrade(
  prisma: PrismaClient,
  provider: BillingProvider,
  trainerId: string,
  origin: string,
  now: Date = new Date(),
): Promise<BillingRedirect> {
  const limit = { scope: "checkout", subject: trainerId, ...CHECKOUT_LIMIT };
  if (!(await consumeRateLimit(prisma, limit, now))) return "limit";
  const trainer = await prisma.trainerProfile.findUnique({
    where: { id: trainerId },
    select: { user: { select: { email: true } } },
  });
  if (!trainer) return "not-found";

  const customerId = await ensureCustomer(prisma, provider, trainerId, trainer.user.email);
  await syncCustomer(prisma, provider, customerId, () => now);
  const account = await prisma.billingAccount.findUniqueOrThrow({ where: { customerId } });
  const returnUrl = `${origin}/trainer/billing`;
  if (account.entitled) {
    return { url: await provider.createPortal({ customerId, returnUrl }) };
  }
  // Two tabs within the hour get one checkout page. A new one once a subscription has existed.
  const hour = Math.floor(now.getTime() / 3_600_000);
  const url = await provider.createCheckout({
    customerId,
    successUrl: `${returnUrl}?checkout=success`,
    cancelUrl: returnUrl,
    idempotencyKey: `checkout:${customerId}:${account.subscriptionId ?? "first"}:${hour}`,
  });
  return { url };
}

export async function openPortal(
  prisma: PrismaClient,
  provider: BillingProvider,
  trainerId: string,
  origin: string,
): Promise<BillingRedirect> {
  const account = await prisma.billingAccount.findUnique({ where: { trainerId } });
  if (!account) return "not-found";
  const url = await provider.createPortal({
    customerId: account.customerId,
    returnUrl: `${origin}/trainer/billing`,
  });
  return { url };
}
