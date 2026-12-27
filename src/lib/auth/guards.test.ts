import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { UserRole } from "@/generated/prisma/enums";
import { createTestDatabase, type TestDatabase } from "@/test/db";

import { authorize, findCurrentUser, type CurrentUser } from "./access";
import { createRoleGuard } from "./api";

const as = (role: UserRole): CurrentUser => ({ id: "u1", name: "U", email: null, role });

describe("authorize", () => {
  it.each([
    [null, ["TRAINER"], "unauthenticated"],
    [as("CLIENT"), ["TRAINER"], "forbidden"],
    [as("ADMIN"), ["TRAINER", "CLIENT"], "forbidden"],
    [as("CLIENT"), ["TRAINER", "CLIENT"], "allowed"],
  ] as const)("%o for %o is %s", (user, roles, expected) => {
    expect(authorize(user, roles)).toBe(expected);
  });
});

describe("findCurrentUser", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  it("reflects a role change or deletion at once, whatever the cookie says", async () => {
    const { id } = await db.prisma.user.create({ data: { name: "U", role: "ADMIN" } });
    const session = { user: { id } };

    await db.prisma.user.update({ where: { id }, data: { role: "TRAINER" } });
    expect(await findCurrentUser(db.prisma, session)).toMatchObject({ role: "TRAINER" });

    await db.prisma.user.delete({ where: { id } });
    expect(await findCurrentUser(db.prisma, session)).toBeNull();
    expect(await findCurrentUser(db.prisma, null)).toBeNull();
  });
});

describe("withRole", () => {
  const call = (user: CurrentUser | null, init: RequestInit = {}) => {
    const withRole = createRoleGuard(async () => user);
    const route = withRole(["TRAINER"], async (_request, current) =>
      Response.json({ id: current.id }),
    );
    return route(new Request("http://app.test/api/x", init), {});
  };
  const post = (origin?: string): RequestInit => ({
    method: "POST",
    headers: { host: "app.test", ...(origin && { origin }) },
  });

  it("answers 401, 403 or runs the handler", async () => {
    expect((await call(null)).status).toBe(401);
    expect((await call(as("CLIENT"))).status).toBe(403);
    expect(await (await call(as("TRAINER"))).json()).toEqual({ id: "u1" });
  });

  it.each([
    ["http://app.test", 200],
    ["https://evil.test", 403],
    ["null", 403],
    [undefined, 403],
  ])("treats a POST from origin %s as %i", async (origin, status) => {
    expect((await call(as("TRAINER"), post(origin))).status).toBe(status);
  });
});

/** Fails when someone adds a page, API route or server action and forgets to guard it. */
describe("every route is guarded or explicitly public", () => {
  const PUBLIC = [
    "page.tsx",
    "offline/page.tsx",
    // Shown after the account, and so the session, is gone. It reads nothing.
    "account/deleted/page.tsx",
    "signin/page.tsx",
    "signin/check-email/page.tsx",
    "api/health/route.ts",
    "api/auth/[...nextauth]/route.ts",
    // Invitees have no account yet; the link token is checked instead.
    "invite/[token]/page.tsx",
    "invite/[token]/actions.ts",
    // Recipients do not sign in to stop mail; a signed token is checked instead.
    "unsubscribe/[token]/page.tsx",
    "api/unsubscribe/[token]/route.ts",
    // Called by Resend: the signature is checked instead.
    "api/webhooks/resend/route.ts",
    // Called by Stripe: the signature is checked instead.
    "api/webhooks/stripe/route.ts",
    // Called by Meta: the signature (or, to set it up, the verify token) is checked instead.
    "api/webhooks/whatsapp/route.ts",
    // Called by the scheduler: CRON_SECRET is checked instead.
    "api/cron/dispatch/route.ts",
  ];
  const appDir = fileURLToPath(new URL("../../app", import.meta.url));
  const routes = readdirSync(appDir, { recursive: true, encoding: "utf8" })
    .map((file) => file.split(path.sep).join("/"))
    .filter((file) => /(^|\/)(page\.tsx|route\.ts|actions\.ts)$/.test(file));

  it.each(routes.filter((file) => !PUBLIC.includes(file)))("%s", (file) => {
    const source = readFileSync(path.join(appDir, file), "utf8");
    expect(source).toMatch(/\b(requireRole|requireTrainerProfile|withRole|getCurrentUser)\(/);
  });
});
