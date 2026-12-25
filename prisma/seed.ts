/**
 * Loads synthetic demo data. Run with `npm run db:seed` (or via `prisma migrate reset`).
 */
import { createPrismaClient } from "../src/lib/db";
import { resolveDatabaseUrl } from "../src/lib/db-provider";
import { assertSeedAllowed, seed } from "../src/lib/seed/seed";

async function main(): Promise<void> {
  assertSeedAllowed(process.env);
  const prisma = createPrismaClient(resolveDatabaseUrl(process.env));
  try {
    await seed(prisma);
    process.stdout.write("Seeded synthetic demo data.\n");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
