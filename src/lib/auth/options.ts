import type { AuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";

import type { PrismaClient } from "@/generated/prisma/client";
import type { Mailer } from "@/lib/mail/mailer";
import { consumeRateLimit } from "@/lib/rate-limit";

import { createAuthAdapter } from "./adapter";
import { bootstrapAdmin, parseAdminEmails } from "./admin";
import { normalizeEmail } from "./email";
import { MAGIC_LINK_LIMIT, magicLinkProvider } from "./magic-link";

type Env = Record<string, string | undefined>;

/**
 * Without NEXTAUTH_SECRET, NextAuth derives a development secret from its options, and
 * `getServerSession` passes different options from the route handler, so the cookie one signs
 * the other cannot read. A fixed, public value keeps local sign-in working with no setup.
 * Production gets no fallback: NextAuth refuses to run without a real secret.
 */
export function authSecret(env: Env): string | undefined {
  if (env.NEXTAUTH_SECRET) return env.NEXTAUTH_SECRET;
  return env.NODE_ENV === "production" ? undefined : "fireup-development-only-not-secret";
}

/** Google sign-in is offered only when both credentials are present. */
export function googleEnabled(env: Env): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

/** Google's profile says whether it has checked the address; anything but `true` is a no. */
function hasVerifiedEmail(profile: unknown): profile is { email: string } {
  const claims = profile as { email?: unknown; email_verified?: unknown } | undefined;
  return claims?.email_verified === true && typeof claims.email === "string";
}

export function createAuthOptions({
  prisma,
  mailer,
  env,
}: {
  prisma: PrismaClient;
  mailer: Mailer;
  env: Env;
}): AuthOptions {
  const adminEmails = parseAdminEmails(env.ADMIN_EMAILS);

  return {
    secret: authSecret(env),
    adapter: createAuthAdapter(prisma),
    providers: [
      magicLinkProvider(mailer),
      ...(googleEnabled(env)
        ? [
            GoogleProvider({
              clientId: env.GOOGLE_CLIENT_ID!,
              clientSecret: env.GOOGLE_CLIENT_SECRET!,
            }),
          ]
        : []),
    ],
    // The token carries only the user id. Role is read from the database on each request
    // (see access.ts), so demoting or deleting someone takes effect immediately.
    session: { strategy: "jwt", maxAge: 30 * 24 * 60 * 60 },
    pages: { signIn: "/signin", error: "/signin", verifyRequest: "/signin/check-email" },
    callbacks: {
      async signIn({ user, account, profile, email }) {
        if (account?.provider === "google" && !hasVerifiedEmail(profile)) return false;
        if (email?.verificationRequest && account) {
          const allowed = await consumeRateLimit(prisma, {
            scope: "magic-link",
            subject: account.providerAccountId,
            ...MAGIC_LINK_LIMIT,
          });
          if (!allowed) return "/signin?error=RateLimited";
          return true;
        }
        // Said only once the person has proved the address is theirs: asking for a link gets
        // the same answer for every address.
        const suspended = await prisma.user.count({
          where: {
            suspendedAt: { not: null },
            OR: [{ id: user.id }, ...(user.email ? [{ email: normalizeEmail(user.email) }] : [])],
          },
        });
        return suspended > 0 ? "/signin?error=Suspended" : true;
      },
      session({ session, token }) {
        if (session.user && token.sub) session.user.id = token.sub;
        return session;
      },
    },
    events: {
      async signIn({ user, account, profile }) {
        if (!user.email) return;
        const current = normalizeEmail(user.email);
        // A link proves the address it was sent to; Google proves the one in its profile,
        // which for an account linked while signed in may differ from the user's own.
        const proven =
          account?.type === "email"
            ? current
            : hasVerifiedEmail(profile)
              ? normalizeEmail(profile.email)
              : null;
        if (proven !== current) return;

        await prisma.user.updateMany({
          where: { id: user.id, emailVerifiedAt: null },
          data: { emailVerifiedAt: new Date() },
        });
        await bootstrapAdmin(prisma, { provenEmail: proven, adminEmails });
      },
    },
    logger: {
      // NextAuth passes whole errors and request details, which can hold email addresses and
      // tokens. Log only what identifies the failure.
      error(code, metadata) {
        const cause = metadata instanceof Error ? metadata : metadata?.error;
        console.error(`[auth] ${code}${cause instanceof Error ? ` (${cause.name})` : ""}`);
      },
      warn(code) {
        console.warn(`[auth] ${code}`);
      },
      debug() {},
    },
  };
}
