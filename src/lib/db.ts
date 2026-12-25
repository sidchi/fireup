import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "@/generated/prisma/client";

import { databaseProvider, resolveDatabaseUrl } from "./db-provider";

/** Connections per server instance. Kept small: every warm serverless instance has a pool. */
export const POSTGRES_POOL_MAX = 5;

export type CreatePrismaClientOptions = {
  /** Postgres only: the schema (namespace) queries run against. Tests use one per database. */
  schema?: string;
};

/**
 * Creates a client for `url`, choosing the driver adapter from its scheme. The generated
 * client is built for one provider (the one DATABASE_URL selected at `prisma generate`).
 * Query logging stays off: parameters hold health data and contact details.
 */
export function createPrismaClient(
  url: string,
  options: CreatePrismaClientOptions = {},
): PrismaClient {
  const adapter =
    databaseProvider(url) === "sqlite"
      ? new PrismaBetterSqlite3({ url })
      : new PrismaPg(
          { connectionString: url, max: POSTGRES_POOL_MAX },
          options.schema ? { schema: options.schema } : undefined,
        );
  return new PrismaClient({ adapter });
}

const globalForPrisma = globalThis as typeof globalThis & { prisma?: PrismaClient };

/** One client per process, cached on globalThis so hot reloads don't leak pools. */
export function getPrisma(): PrismaClient {
  globalForPrisma.prisma ??= createPrismaClient(resolveDatabaseUrl(process.env));
  return globalForPrisma.prisma;
}
