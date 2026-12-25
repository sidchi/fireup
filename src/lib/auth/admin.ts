import type { PrismaClient } from "@/generated/prisma/client";

import { normalizeEmail } from "./email";

/** Parses ADMIN_EMAILS, a comma-separated list. */
export function parseAdminEmails(value: string | undefined): string[] {
  return (value ?? "").split(",").map(normalizeEmail).filter(Boolean);
}

/**
 * Creates the first admin: whoever signs in with a listed address while no admin exists. Once
 * there is one, the list does nothing, so a later edit to an environment variable cannot
 * quietly grant access. Accounts that already act as a trainer or client are never promoted:
 * an admin account is a separate one.
 *
 * `provenEmail` must be an address this sign-in proved the person controls.
 */
export async function bootstrapAdmin(
  prisma: PrismaClient,
  { provenEmail, adminEmails }: { provenEmail: string; adminEmails: string[] },
): Promise<boolean> {
  const email = normalizeEmail(provenEmail);
  if (!adminEmails.includes(email)) return false;
  if ((await prisma.user.count({ where: { role: "ADMIN" } })) > 0) return false;

  const { count } = await prisma.user.updateMany({
    where: { email, role: "TRAINER", trainerProfile: null, clientProfiles: { none: {} } },
    data: { role: "ADMIN" },
  });
  return count === 1;
}
