import { expect, test } from "@playwright/test";

import { signInNewTrainer } from "./helpers";

test("a trainer upgrades to Pro with simulated payments, then cancels", async ({ page }) => {
  await signInNewTrainer(page);
  await page.getByRole("link", { name: "Plan and billing" }).click();
  await expect(page.getByRole("heading", { name: "You are on the Free plan" })).toBeVisible();

  await page.getByRole("button", { name: "Upgrade to Pro" }).click();
  await page.getByRole("button", { name: "Pay with test card" }).click();
  await expect(page.getByRole("heading", { name: "You are on the Pro plan" })).toBeVisible();
  await expect(page.getByText("0 of 5000 plan messages used this month.")).toBeVisible();

  await page.getByRole("button", { name: "Manage subscription" }).click();
  await page.getByRole("button", { name: "Cancel subscription" }).click();
  await expect(page.getByRole("heading", { name: "You are on the Free plan" })).toBeVisible();
});
