/**
 * The monthly allowance of plan messages per trainer. One business number and one mail domain
 * serve everyone, so what a trainer can cost is capped on the server.
 */
import type { Prisma, PrismaClient } from "@/generated/prisma/client";

/** "YYYY-MM". UTC, so that every server instance agrees on when a month ends. */
export const usagePeriod = (now: Date) => now.toISOString().slice(0, 7);

export async function findUsage(prisma: PrismaClient, trainerId: string, now: Date) {
  const period = usagePeriod(now);
  const [trainer, usage] = await Promise.all([
    prisma.trainerProfile.findUniqueOrThrow({
      where: { id: trainerId },
      select: { monthlyMessageQuota: true },
    }),
    prisma.messageUsage.findUnique({ where: { trainerId_period: { trainerId, period } } }),
  ]);
  return { used: usage?.used ?? 0, quota: trainer.monthlyMessageQuota };
}

/** Makes sure the month's counter exists. Outside any transaction, so losing a race is fine. */
export async function openUsage(prisma: PrismaClient, trainerId: string, period: string) {
  const where = { trainerId_period: { trainerId, period } };
  if (await prisma.messageUsage.findUnique({ where })) return;
  try {
    await prisma.messageUsage.create({ data: { trainerId, period } });
  } catch (error) {
    if ((error as { code?: string }).code !== "P2002") throw error;
  }
}

/**
 * Adds `units` if they all fit. The test and the increment are one update, so two runs cannot
 * both take the last of an allowance.
 */
export async function chargeUsage(
  tx: Prisma.TransactionClient,
  { trainerId, period, units }: { trainerId: string; period: string; units: number },
  quota: number,
): Promise<boolean> {
  const { count } = await tx.messageUsage.updateMany({
    where: { trainerId, period, used: { lte: quota - units } },
    data: { used: { increment: units } },
  });
  return count === 1;
}
