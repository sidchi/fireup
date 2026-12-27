import type { PrismaClient } from "@/generated/prisma/client";
import type { UserRole } from "@/generated/prisma/enums";

export type CurrentUser = {
  id: string;
  name: string;
  email: string | null;
  role: UserRole;
};

export type AccessDecision = "allowed" | "unauthenticated" | "forbidden";

/**
 * The signed-in user as the database knows them now, or null. A deleted or suspended user is
 * signed out.
 */
export async function findCurrentUser(
  prisma: PrismaClient,
  session: { user?: { id?: string } } | null,
): Promise<CurrentUser | null> {
  const id = session?.user?.id;
  if (!id) return null;
  return prisma.user.findUnique({
    where: { id, suspendedAt: null },
    select: { id: true, name: true, email: true, role: true },
  });
}

/**
 * Roles do not inherit. In particular an admin is not a trainer: managing accounts is not a
 * reason to read a client's health data.
 */
export function authorize(user: CurrentUser | null, roles: readonly UserRole[]): AccessDecision {
  if (!user) return "unauthenticated";
  return roles.includes(user.role) ? "allowed" : "forbidden";
}

export const HOME_PATHS: Record<UserRole, string> = {
  TRAINER: "/trainer",
  CLIENT: "/client",
  ADMIN: "/admin",
};
