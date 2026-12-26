import { expect, test } from "@playwright/test";

import { unsubscribeToken } from "../src/lib/messaging/email/unsubscribe";
import { E2E_SECRET } from "./env";

test("an unsubscribe link asks first, then confirms", async ({ page }) => {
  // No such channel: the answer is the same, and the run needs no database setup.
  const response = await page.goto(`/unsubscribe/${unsubscribeToken(E2E_SECRET, "e2echannel")}`);
  expect(response?.headers()["referrer-policy"]).toBe("no-referrer");

  await page.getByRole("button", { name: "Unsubscribe" }).click();

  await expect(page.getByRole("status")).toContainText("You are unsubscribed");
});

test("a tampered link offers nothing to press", async ({ page }) => {
  await page.goto("/unsubscribe/e2echannel.forged");

  await expect(page.getByText("not valid")).toBeVisible();
  await expect(page.getByRole("button")).toHaveCount(0);
});
