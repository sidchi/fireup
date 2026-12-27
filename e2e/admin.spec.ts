import { expect, test } from "@playwright/test";

import { E2E_ADMIN_EMAIL } from "./env";
import { requestLink, signInLink, signInNewTrainer } from "./helpers";

test("the listed address becomes admin, manages a trainer and leaves a record", async ({
  page,
  browser,
}, testInfo) => {
  // Only one admin can be bootstrapped per database, so one project is enough.
  test.skip(testInfo.project.name !== "desktop");

  const trainerContext = await browser.newContext();
  const trainer = await trainerContext.newPage();
  const email = await signInNewTrainer(trainer);

  await page.goto("/signin");
  await requestLink(page, E2E_ADMIN_EMAIL);
  await page.goto(await signInLink(E2E_ADMIN_EMAIL));
  await expect(page.getByRole("heading", { name: "Administration" })).toBeVisible();

  await page.getByRole("link", { name: "Accounts" }).click();
  await page.getByLabel("Name or email").fill(email);
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("listitem").getByRole("link").click();

  await page.getByLabel("Tier").selectOption("PRO");
  await page.getByRole("button", { name: "Change tier" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");
  await expect(page.getByLabel("Monthly quota")).toHaveValue("5000");

  await page.getByLabel("Reason").selectOption("SPAM");
  await page.getByRole("button", { name: "Suspend" }).click();
  await expect(page.getByText(/Suspended on .*: Spam/)).toBeVisible();

  // The trainer's open session stops working on the next request.
  expect((await trainer.request.get("/api/me")).status()).toBe(401);
  await trainer.goto("/trainer");
  await expect(trainer).toHaveURL(/\/signin/);

  await page.getByRole("button", { name: "Lift suspension" }).click();
  await expect(page.getByRole("button", { name: "Suspend" })).toBeVisible();
  expect((await trainer.request.get("/api/me")).status()).toBe(200);
  await trainerContext.close();

  await page.getByRole("link", { name: "Audit log" }).click();
  for (const action of ["Changed tier", "Suspended account", "Lifted suspension"]) {
    await expect(page.getByRole("listitem").filter({ hasText: action }).first()).toBeVisible();
  }
});
