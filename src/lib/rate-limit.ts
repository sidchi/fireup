import { createHash } from "node:crypto";

import type { PrismaClient } from "@/generated/prisma/client";

const RETENTION_MS = 24 * 60 * 60 * 1000;

export type RateLimit = {
  /** What is being limited, e.g. "magic-link". Keeps unrelated limits apart. */
  scope: string;
  /** Who, e.g. an email address. Only a hash is stored. */
  subject: string;
  limit: number;
  windowMs: number;
};

/**
 * Counts one attempt and says whether it is within the limit. Fixed windows: simple and
 * atomic, at the cost of allowing up to twice the limit across a window boundary.
 *
 * The count is incremented by the database, not read and written back, so concurrent requests
 * on different server instances cannot all slip under the limit.
 */
export async function consumeRateLimit(
  prisma: PrismaClient,
  { scope, subject, limit, windowMs }: RateLimit,
  now: Date = new Date(),
): Promise<boolean> {
  const key = createHash("sha256").update(`${scope}:${subject}`).digest("hex");
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);

  const increment = () =>
    prisma.rateLimitWindow.upsert({
      where: { key_windowStart: { key, windowStart } },
      create: { key, windowStart },
      update: { count: { increment: 1 } },
      select: { count: true },
    });
  // Two first requests can both try to insert; the loser retries and finds the row.
  const { count } = await increment().catch((error: unknown) => {
    if ((error as { code?: string }).code === "P2002") return increment();
    throw error;
  });

  if (count === 1) {
    await prisma.rateLimitWindow.deleteMany({
      where: { windowStart: { lt: new Date(now.getTime() - RETENTION_MS) } },
    });
  }
  return count <= limit;
}
