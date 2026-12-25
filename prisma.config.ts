import { existsSync } from "node:fs";

import { defineConfig } from "prisma/config";

import { databaseProvider, PRISMA_PATHS, resolveDatabaseUrl } from "./src/lib/db-provider";

// The Prisma CLI does not read .env files on its own (Prisma 7). Load the same files
// Next.js does, most specific first; variables already set in the shell win.
for (const file of [".env.local", ".env"]) {
  if (existsSync(file)) process.loadEnvFile(file);
}

// Migrations need session-level features (advisory locks) that transaction-mode poolers
// don't provide, so the CLI prefers DIRECT_URL over the app's pooled DATABASE_URL.
const url = process.env.DIRECT_URL || resolveDatabaseUrl(process.env);

// The connection string picks the schema, so `prisma generate` builds a client for the
// database this environment actually uses, and `migrate deploy` applies its migrations.
const paths = PRISMA_PATHS[databaseProvider(url)];

export default defineConfig({
  schema: paths.schema,
  migrations: {
    path: paths.migrations,
    seed: "tsx prisma/seed.ts",
  },
  datasource: { url },
});
