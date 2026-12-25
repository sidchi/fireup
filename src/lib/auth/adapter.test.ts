import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDatabase, type TestDatabase } from "@/test/db";

import { createAuthAdapter } from "./adapter";

describe("auth adapter", () => {
  let db: TestDatabase;
  let adapter: ReturnType<typeof createAuthAdapter>;
  beforeAll(async () => {
    db = await createTestDatabase();
    adapter = createAuthAdapter(db.prisma);
  });
  afterAll(() => db.dispose());

  const signUp = (email: string) => adapter.createUser!({ email, emailVerified: null });

  it("signs a new person up as a trainer under a lower-cased address", async () => {
    const created = await signUp("New.Person@Example.com");

    expect(created).toMatchObject({ email: "new.person@example.com", name: "new.person" });
    expect(await adapter.getUserByEmail!("NEW.PERSON@example.com")).toEqual(created);
    expect(await db.prisma.user.findUnique({ where: { id: created.id } })).toMatchObject({
      role: "TRAINER",
    });
  });

  it("redeems a magic link once, even when clicked twice at the same moment", async () => {
    const token = {
      identifier: "once@example.com",
      token: "hashed-token",
      expires: new Date(Date.now() + 60_000),
    };
    await adapter.createVerificationToken!(token);
    const redeem = () => adapter.useVerificationToken!(token);

    const results = await Promise.all([redeem(), redeem()]);

    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("will not redeem a token for a different address", async () => {
    const expires = new Date(Date.now() + 60_000);
    await adapter.createVerificationToken!({
      identifier: "mine@example.com",
      token: "t1",
      expires,
    });

    const stolen = await adapter.useVerificationToken!({
      identifier: "theirs@example.com",
      token: "t1",
    });

    expect(stolen).toBeNull();
  });

  it("links a Google account without keeping its tokens", async () => {
    const user = await signUp("google.user@example.com");
    await adapter.linkAccount!({
      userId: user.id,
      type: "oauth",
      provider: "google",
      providerAccountId: "google-123",
      access_token: "secret-access",
      refresh_token: "secret-refresh",
    });

    const found = await adapter.getUserByAccount!({
      provider: "google",
      providerAccountId: "google-123",
    });

    expect(found?.id).toBe(user.id);
    expect(JSON.stringify(await db.prisma.account.findMany())).not.toContain("secret");
  });
});
