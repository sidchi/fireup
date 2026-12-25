import { expect, test } from "@playwright/test";

import { acceptInvite, signInNewTrainer } from "./helpers";

test("a trainer schedules a weekly session, skips a date and sees the calendar", async ({
  page,
  browser,
}) => {
  await signInNewTrainer(page);
  await acceptInvite(page, browser, "Asha (demo)");

  await page.getByRole("link", { name: "Plans for Asha (demo)" }).click();
  await page.getByLabel("Plan title").fill("Foundations");
  await page.getByRole("button", { name: "Create plan" }).click();
  await page.getByLabel("Session title").fill("Day A");
  await page.getByRole("button", { name: "Create session" }).click();
  const when = page.getByRole("region", { name: "When" });
  await expect(when).toContainText("Draft: not scheduled");

  // A date safely ahead of whenever this runs.
  const start = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const form = page.getByRole("form", { name: "Schedule" });
  await form.getByLabel("How often").selectOption("WEEKLY");
  await form.getByLabel("Start date").fill(start);
  await form.getByLabel("Time", { exact: true }).fill("07:30");
  await form.getByRole("button", { name: "Save schedule" }).click();
  await expect(form.getByRole("status")).toHaveText("Schedule saved.");
  await expect(when).toContainText("Weekly on");

  const dates = page.getByRole("list", { name: "Upcoming dates" });
  await expect(dates.getByRole("listitem")).toHaveCount(8);
  await dates.getByRole("button", { name: /^Skip/ }).first().click();
  await expect(dates.getByRole("listitem").first()).toContainText("Skipped");

  await dates.getByRole("button", { name: /^Restore/ }).click();
  await expect(dates.getByRole("listitem").first()).not.toContainText("Skipped");

  const first = dates.getByRole("listitem").first();
  await first.getByText("Move", { exact: false }).first().click();
  await first.getByLabel("New date").fill(start);
  await first.getByLabel("New time").fill("18:00");
  await first.getByRole("button", { name: "Move to this time" }).click();
  await expect(dates.getByRole("listitem").first()).toContainText("18:00");

  await page.goto(`/trainer/calendar?week=${start}`);
  await expect(page.getByRole("link", { name: "Day A · Asha (demo)" })).toBeVisible();
});
