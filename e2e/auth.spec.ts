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
  // A new trainer is sent to set up their profile first.
  await expect(page.getByRole("heading", { name: "Set up your profile" })).toBeVisible();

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

test("a trainer onboards, corrects a mistake without retyping, and edits the profile", async ({
  page,
}) => {
  const address = `trainer-${randomUUID()}@example.com`;
  await page.goto("/signin?callbackUrl=%2Ftrainer");
  await requestLink(page, address);
  await page.goto(await signInLink(address));
  await expect(page).toHaveURL(/\/trainer\/onboarding$/);

  await page.getByLabel("Business name").fill("Priya Fitness (demo)");
  await page.getByLabel("Time zone").selectOption("Asia/Kolkata");
  await page.getByLabel("Monday closes", { exact: true }).fill("08:00");
  await page.getByRole("button", { name: "Finish setup" }).click();

  await expect(page.getByRole("group", { name: "Monday" })).toContainText(
    "Closing time must be after opening time.",
  );
  await expect(page.getByLabel("Business name")).toHaveValue("Priya Fitness (demo)");
  await expect(page.getByLabel("Time zone")).toHaveValue("Asia/Kolkata");

  await page.getByLabel("Monday closes", { exact: true }).fill("12:00");
  await page.getByRole("button", { name: "Finish setup" }).click();
  const card = page.getByRole("region", { name: "Your profile" });
  await expect(card).toContainText("Priya Fitness (demo)");
  await expect(card).toContainText("Fitness trainer · Asia/Kolkata");
  await expect(page.getByText("09:00–12:00")).toBeVisible();

  await page.getByRole("link", { name: "Edit profile" }).click();
  await page.getByLabel("Dietitian").check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(card).toContainText("Dietitian · Asia/Kolkata");
});
