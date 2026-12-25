import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { E2E_ADMIN_EMAIL, E2E_OUTBOX_DIR } from "./env";

/** The sign-in link most recently "sent" to `address`. */
async function signInLink(address: string): Promise<string> {
  let link: string | undefined;
  await expect
    .poll(async () => {
      const files = (await readdir(E2E_OUTBOX_DIR).catch(() => [])).sort().reverse();
      for (const file of files) {
        const email = JSON.parse(await readFile(path.join(E2E_OUTBOX_DIR, file), "utf8"));
        if (email.to === address) return (link = email.text.match(/https?:\/\/\S+/)?.[0]);
      }
    })
    .toBeTruthy();
  return link!;
}

async function requestLink(page: Page, address: string) {
  await page.getByLabel("Email address").fill(address);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
}

test("a new trainer signs in by email link, stays in their own area and signs out", async ({
  page,
}) => {
  const address = `trainer-${randomUUID()}@example.com`;

  await page.goto("/trainer");
  await expect(page).toHaveURL(/\/signin\?callbackUrl=%2Ftrainer$/);

  await requestLink(page, address);
  const link = await signInLink(address);
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Trainer home" })).toBeVisible();

  const me = await page.request.get("/api/me");
  expect(await me.json()).toMatchObject({ role: "TRAINER" });
  expect((await page.goto("/admin"))?.status()).toBe(404);

  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  expect((await page.request.get("/api/me")).status()).toBe(401);

  // The link was spent.
  await page.goto(link);
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "expired or was already used",
  );
});

test("the listed address bootstraps the admin", async ({ page }, testInfo) => {
  // Only one admin can be bootstrapped per database, so one project is enough.
  test.skip(testInfo.project.name !== "desktop");

  await page.goto("/signin");
  await requestLink(page, E2E_ADMIN_EMAIL);
  await page.goto(await signInLink(E2E_ADMIN_EMAIL));

  await expect(page.getByRole("heading", { name: "Administration" })).toBeVisible();
});
