import { expect, test } from "@playwright/test";

import { acceptInvite, requestLink, signInLink, signInNewTrainer } from "./helpers";

test("a client sees today's plan, ticks it off, writes back and reads it offline", async ({
  page,
  browser,
}) => {
  await signInNewTrainer(page);
  const email = await acceptInvite(page, browser, "Asha (demo)");

  await page.getByRole("link", { name: "Plans for Asha (demo)" }).click();
  await page.getByLabel("Plan title").fill("Foundations");
  await page.getByRole("button", { name: "Create plan" }).click();
  await page.getByLabel("Session title").fill("Morning mobility");
  await page.getByRole("button", { name: "Create session" }).click();
  // Today, at the last minute of it: the browsers and the server share a time zone.
  const today = new Intl.DateTimeFormat("en-CA").format(new Date());
  const schedule = page.getByRole("form", { name: "Schedule" });
  await schedule.getByLabel("How often").selectOption("ONCE");
  await schedule.getByLabel(/date/i).first().fill(today);
  await schedule.getByLabel("Time", { exact: true }).fill("23:59");
  await schedule.getByRole("button", { name: "Save schedule" }).click();
  await expect(schedule.getByRole("status")).toHaveText("Schedule saved.");

  const context = await browser.newContext();
  const client = await context.newPage();
  await client.goto("/signin?callbackUrl=%2Fclient");
  await requestLink(client, email);
  await client.goto(await signInLink(email));

  const card = client.getByRole("article", { name: "Morning mobility" });
  await expect(card).toContainText("23:59");
  await card.getByRole("button", { name: /^Mark done/ }).click();
  await expect(card).toContainText("Done");

  const message = client.getByRole("form", { name: "Message" });
  await message
    .getByLabel("To")
    .selectOption({ label: "Priya Fitness (demo), about Morning mobility" });
  await message.getByLabel("Your message").fill("Hips felt much looser");
  await message.getByRole("button", { name: "Send" }).click();
  await expect(client.getByRole("status")).toHaveText("Sent.");
  await expect(message.getByLabel("Your message")).toHaveValue("");

  await client.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await client.goto("/client");
  await expect(client.getByRole("heading", { name: "You're offline" })).toBeVisible();
  const saved = client.getByRole("region", { name: /^Today's plan/ });
  await expect(saved).toContainText("Morning mobility");
  await expect(saved).toContainText("Done");

  // Signing out takes the copy with it.
  await context.setOffline(false);
  await client.goto("/client");
  await client.getByRole("button", { name: "Sign out" }).click();
  await expect(client.getByRole("heading", { level: 1, name: "fireup" })).toBeVisible();
  await context.setOffline(true);
  await client.goto("/client");
  await expect(client.getByRole("heading", { name: "You're offline" })).toBeVisible();
  await expect(saved).toBeHidden();
  await context.close();

  await page.goto("/trainer/inbox");
  await page.getByRole("link", { name: "Asha (demo)" }).click();
  const thread = page.getByRole("list", { name: "Messages" });
  await expect(thread).toContainText("Hips felt much looser");
  await expect(thread).toContainText("In the app");
});
