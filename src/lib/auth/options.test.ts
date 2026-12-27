import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { Email } from "@/lib/mail/mailer";
import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createPair } from "@/test/factories";

import { bootstrapAdmin, parseAdminEmails } from "./admin";
import { MAGIC_LINK_LIMIT, magicLinkEmail } from "./magic-link";
import { createAuthOptions, googleEnabled } from "./options";

let db: TestDatabase;
const sent: Email[] = [];
const mailer = { send: async (email: Email) => void sent.push(email) };

beforeAll(async () => {
  db = await createTestDatabase();
});
afterAll(() => db.dispose());
beforeEach(async () => {
  await db.prisma.user.deleteMany();
  sent.length = 0;
});
afterEach(() => vi.restoreAllMocks());

const ADMIN = "admin@example.com";
const options = (env: Record<string, string> = {}) =>
  createAuthOptions({ prisma: db.prisma, mailer, env: { ADMIN_EMAILS: ADMIN, ...env } });

const newUser = (email: string) =>
  db.prisma.user.create({ data: { email, name: "Someone", role: "TRAINER" } });
const roleOf = async (id: string) =>
  (await db.prisma.user.findUniqueOrThrow({ where: { id } })).role;

type SignIn = NonNullable<ReturnType<typeof options>["callbacks"]>["signIn"];
type SignInArgs = Parameters<NonNullable<SignIn>>[0];
type EventArgs = Parameters<
  NonNullable<NonNullable<ReturnType<typeof options>["events"]>["signIn"]>
>[0];

const emailAccount = (email: string) => ({
  type: "email" as const,
  provider: "email",
  providerAccountId: email,
});
const googleAccount = { type: "oauth" as const, provider: "google", providerAccountId: "g-1" };

describe("providers", () => {
  it("offers Google only when both credentials are set", () => {
    expect(googleEnabled({ GOOGLE_CLIENT_ID: "id" })).toBe(false);
    expect(options().providers.map((p) => p.id)).toEqual(["email"]);
    const env = { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" };
    expect(options(env).providers.map((p) => p.id)).toEqual(["email", "google"]);
  });

  it("falls back to a fixed secret in development only", () => {
    expect(options().secret).toBeTruthy();
    expect(options({ NODE_ENV: "production" }).secret).toBeUndefined();
    expect(options({ NODE_ENV: "production", NEXTAUTH_SECRET: "s" }).secret).toBe("s");
  });

  it("escapes the sign-in link in the HTML body", () => {
    const { html, text } = magicLinkEmail("a@example.com", 'https://x.test/?a=1&b="2"');
    expect(html).toContain('href="https://x.test/?a=1&amp;b=&quot;2&quot;"');
    expect(text).toContain('https://x.test/?a=1&b="2"');
  });
});

describe("signIn callback", () => {
  const signIn = (args: Partial<SignInArgs>) => options().callbacks!.signIn!(args as SignInArgs);

  it("limits how many links one address can be sent", async () => {
    const request = () =>
      signIn({
        account: emailAccount("flooded@example.com"),
        email: { verificationRequest: true },
      });

    for (let i = 0; i < MAGIC_LINK_LIMIT.limit; i++) expect(await request()).toBe(true);
    expect(await request()).toBe("/signin?error=RateLimited");
  });

  it("refuses a suspended account once it proves its address, not when it asks", async () => {
    const user = await newUser("banned@example.com");
    await db.prisma.user.update({ where: { id: user.id }, data: { suspendedAt: new Date() } });
    const account = emailAccount("banned@example.com");

    expect(await signIn({ user, account, email: { verificationRequest: true } })).toBe(true);
    expect(await signIn({ user, account })).toBe("/signin?error=Suspended");
    // Google identifies the person by their profile before any id of ours is known.
    const profile = { email: "banned@example.com", email_verified: true };
    const google = { id: "g-subject", email: "Banned@Example.com" };
    expect(await signIn({ user: google, account: googleAccount, profile })).toBe(
      "/signin?error=Suspended",
    );
  });

  it.each([
    [{ email: "a@example.com", email_verified: true }, true],
    [{ email: "a@example.com", email_verified: false }, false],
    [{ email: "a@example.com" }, false],
  ])("accepts Google profile %o: %s", async (profile, expected) => {
    const user = { id: "g-subject", email: profile.email };
    expect(await signIn({ user, account: googleAccount, profile })).toBe(expected);
  });
});

describe("admin bootstrap", () => {
  const signedIn = (args: object) => options().events!.signIn!(args as EventArgs);

  it("promotes the listed address once a link proves it", async () => {
    const user = await newUser(ADMIN);

    await signedIn({ user, account: emailAccount(ADMIN) });

    const after = await db.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.role).toBe("ADMIN");
    expect(after.emailVerifiedAt).toBeInstanceOf(Date);
  });

  it("ignores a Google identity whose address is not the account's", async () => {
    const user = await newUser(ADMIN);
    const profile = { email: "someone.else@example.com", email_verified: true };

    await signedIn({ user, account: googleAccount, profile });

    expect(await roleOf(user.id)).toBe("TRAINER");
  });

  const bootstrap = (provenEmail: string, adminEmails: string[]) =>
    bootstrapAdmin(db.prisma, { provenEmail, adminEmails });

  it("does nothing once an admin exists", async () => {
    await db.prisma.user.create({
      data: { email: "first@example.com", name: "First", role: "ADMIN" },
    });
    const second = await newUser(ADMIN);

    expect(await bootstrap(ADMIN, [ADMIN])).toBe(false);
    expect(await roleOf(second.id)).toBe("TRAINER");
  });

  it("never promotes someone who is already a trainer or a client", async () => {
    const { trainer, user: client } = await createPair(db.prisma);
    const owner = await db.prisma.user.findUniqueOrThrow({ where: { id: trainer.userId } });

    for (const { email, id, role } of [owner, client]) {
      expect(await bootstrap(email!, [email!])).toBe(false);
      expect(await roleOf(id)).toBe(role);
    }
  });

  it("reads a comma-separated list, ignoring case and blanks", () => {
    expect(parseAdminEmails(" A@Example.com, ,b@example.com")).toEqual([
      "a@example.com",
      "b@example.com",
    ]);
    expect(parseAdminEmails(undefined)).toEqual([]);
  });
});

describe("logging", () => {
  it("never writes the details NextAuth attaches to an error", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = new TypeError("bad input for asha.demo@example.com");

    options().logger!.error!("SIGNIN_EMAIL_ERROR", { error, providerId: "email" });

    expect(log).toHaveBeenCalledWith("[auth] SIGNIN_EMAIL_ERROR (TypeError)");
  });
});
