/** The guards wired to this request's cookies. Server code only. */
import { notFound, redirect } from "next/navigation";
import NextAuth, { getServerSession, type AuthOptions } from "next-auth";
import { cache } from "react";

import type { UserRole } from "@/generated/prisma/enums";
import { getPrisma } from "@/lib/db";
import { createMailer } from "@/lib/mail/create";

import { authorize, findCurrentUser, type CurrentUser } from "./access";
import { createRoleGuard } from "./api";
import { createAuthOptions } from "./options";

let options: AuthOptions | undefined;

/** Built on first use, so importing a route during `next build` opens no database. */
export function getAuthOptions(): AuthOptions {
  options ??= createAuthOptions({
    prisma: getPrisma(),
    mailer: createMailer(process.env),
    env: process.env,
  });
  return options;
}

export function authHandler(request: Request, context: unknown): Promise<Response> {
  return NextAuth(getAuthOptions())(request, context);
}

/** Looked up once per request, however many components ask. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  return findCurrentUser(getPrisma(), await getServerSession(getAuthOptions()));
});

/**
 * Page guard: returns the user, or sends a visitor to sign in and gives anyone with the wrong
 * role a 404. Call it in every protected page, not in a layout: layouts are not re-rendered
 * on client-side navigation.
 */
export async function requireRole(path: string, ...roles: UserRole[]): Promise<CurrentUser> {
  const user = await getCurrentUser();
  const decision = authorize(user, roles);
  if (decision === "unauthenticated") {
    redirect(`/signin?callbackUrl=${encodeURIComponent(path)}`);
  }
  if (decision === "forbidden") notFound();
  return user!;
}

/** API route guard. */
export const withRole = createRoleGuard(getCurrentUser);
