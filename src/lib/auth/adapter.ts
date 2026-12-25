import type { Adapter, AdapterAccount, AdapterUser } from "next-auth/adapters";

import type { PrismaClient } from "@/generated/prisma/client";

import { normalizeEmail } from "./email";

const USER_FIELDS = { id: true, email: true, name: true, emailVerifiedAt: true } as const;

type UserRow = {
  id: string;
  email: string | null;
  name: string;
  emailVerifiedAt: Date | null;
};

/** Every user NextAuth handles signs in by email; WhatsApp-only clients never pass through. */
function toAdapterUser({ id, email, name, emailVerifiedAt }: UserRow): AdapterUser {
  return { id, name, email: email ?? "", emailVerified: emailVerifiedAt };
}

/**
 * The parts of NextAuth's adapter that email links and OAuth need with JWT sessions. The
 * stock Prisma adapter is not used because it expects a `Session` model, which here means a
 * workout or meal session, and it stores provider tokens this app has no use for.
 *
 * A person who signs up this way becomes a TRAINER: clients arrive through invites, which
 * create their user first, so signing in later finds it by email.
 */
export function createAuthAdapter(prisma: PrismaClient): Adapter {
  const findUser = async (where: { id: string } | { email: string }) => {
    const user = await prisma.user.findUnique({ where, select: USER_FIELDS });
    return user && toAdapterUser(user);
  };

  return {
    async createUser(data: Omit<AdapterUser, "id">) {
      const email = normalizeEmail(data.email);
      const user = await prisma.user.create({
        data: {
          email,
          name: data.name?.trim() || email.split("@")[0]!,
          role: "TRAINER",
          emailVerifiedAt: data.emailVerified,
        },
        select: USER_FIELDS,
      });
      return toAdapterUser(user);
    },

    getUser: (id) => findUser({ id }),
    getUserByEmail: (email) => findUser({ email: normalizeEmail(email) }),

    async getUserByAccount({ provider, providerAccountId }) {
      const account = await prisma.account.findUnique({
        where: { provider_providerAccountId: { provider, providerAccountId } },
        select: { user: { select: USER_FIELDS } },
      });
      return account && toAdapterUser(account.user);
    },

    /** NextAuth calls this only to mark an address verified. */
    async updateUser({ id, emailVerified }) {
      const user = await prisma.user.update({
        where: { id },
        data: { emailVerifiedAt: emailVerified },
        select: USER_FIELDS,
      });
      return toAdapterUser(user);
    },

    async linkAccount({ userId, type, provider, providerAccountId }: AdapterAccount) {
      await prisma.account.create({ data: { userId, type, provider, providerAccountId } });
    },

    async createVerificationToken({ identifier, token, expires }) {
      await prisma.verificationToken.deleteMany({ where: { expires: { lt: new Date() } } });
      return prisma.verificationToken.create({ data: { identifier, token, expires } });
    },

    /** Deleting is the redemption, so two clicks on one link cannot both succeed. */
    async useVerificationToken({ identifier, token }) {
      try {
        return await prisma.verificationToken.delete({ where: { token, identifier } });
      } catch (error) {
        if ((error as { code?: string }).code === "P2025") return null;
        throw error;
      }
    },
  };
}
