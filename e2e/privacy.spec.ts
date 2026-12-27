import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";

import { acceptInvite, latestMessage, requestLink, signInLink, signInNewTrainer } from "./helpers";

test("a client withdraws consent, downloads their data and deletes their account", async ({
  page,
  browser,
}) => {
  await signInNewTrainer(page);
  const address = await acceptInvite(page, browser, "Asha (demo)");

  const context = await browser.newContext();
  const client = await context.newPage();
  await client.goto("/signin?callbackUrl=%2Fclient");
  // The outbox still holds the invite code, so wait for the message that carries a link.
  await requestLink(client, address);
  await expect.poll(async () => (await latestMessage(address)).text).toMatch(/https?:/);
  await client.goto(await signInLink(address));
  await client.getByRole("link", { name: "Privacy and data" }).click();

  const consent = client.getByRole("article", { name: "Email from Priya Fitness (demo)" });
  await expect(consent.getByText("Allowed", { exact: true })).toBeVisible();
  await consent.getByRole("button", { name: /^Withdraw/ }).click();
  await expect(consent.getByText("Not allowed")).toBeVisible();

  const [download] = await Promise.all([
    client.waitForEvent("download"),
    client.getByRole("link", { name: "Download my data" }).click(),
  ]);
  const data = JSON.parse(await readFile(await download.path(), "utf8"));
  expect(data.account.email).toBe(address);

  await client.getByLabel("Type DELETE to confirm").fill("DELETE");
  await client.getByRole("button", { name: "Delete my account" }).click();
  await expect(client.getByRole("heading", { name: "Account deleted" })).toBeVisible();
  await client.goto("/client");
  await expect(client.getByRole("heading", { name: /^Sign in/ })).toBeVisible();
  await context.close();

  await page.reload();
  await expect(page.getByText(address)).toHaveCount(0);
});
