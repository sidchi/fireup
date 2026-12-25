import { randomInt, randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import { latestMessage, signInNewTrainer } from "./helpers";

test("a trainer invites a client, who verifies both addresses and consents", async ({
  page,
  browser,
}) => {
  const email = `client-${randomUUID()}@example.com`;
  const phone = `+1999${randomInt(1_000_000, 10_000_000)}`;

  await signInNewTrainer(page);
  await page.getByRole("link", { name: "Clients and invites" }).click();
  await page.getByLabel("Client's name").fill("Asha (demo)");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("WhatsApp number, with country code").fill(phone);
  await page.getByRole("button", { name: "Create invite" }).click();

  await expect(page.getByRole("status")).toContainText("We emailed it to them.");
  const link = await page.getByLabel("Invite link (shown only now)").inputValue();
  expect((await latestMessage(email)).text).toContain(link);

  // The client, on their own device with no session.
  const context = await browser.newContext();
  const client = await context.newPage();
  const response = await client.goto(link);
  expect(response?.headers()["referrer-policy"]).toBe("no-referrer");
  await client.getByRole("button", { name: "Send me a code" }).click();
  await expect(client.getByRole("alert").filter({ hasText: "Agree to at least" })).toBeVisible();

  await client.getByLabel(/by email/).check();
  await client.getByLabel(/by WhatsApp/).check();
  await client.getByRole("button", { name: "Send me a code" }).click();

  const emailCode = client.getByLabel(`Code sent to ${email}`);
  await emailCode.fill("abcdef");
  await client.getByRole("button", { name: "Confirm" }).click();
  await expect(client.getByText("That code is not right.").first()).toBeVisible();

  await emailCode.fill((await latestMessage(email)).text!.match(/\b\d{6}\b/)![0]);
  await client.getByLabel(`Code sent to ${phone}`).fill((await latestMessage(phone)).code!);
  await client.getByRole("button", { name: "Confirm" }).click();
  await expect(client.getByRole("heading", { name: "You're in" })).toBeVisible();

  await client.reload();
  await expect(client.getByRole("heading", { name: /no longer works/ })).toBeVisible();
  await context.close();

  await page.reload();
  const clients = page.getByRole("region", { name: "Your clients" });
  await expect(clients).toContainText(`${email} (agreed)`);
  await expect(clients).toContainText(`${phone} (agreed)`);
});

test("a revoked invite stops working", async ({ page }) => {
  await signInNewTrainer(page);
  await page.goto("/trainer/clients");
  await page.getByLabel("Client's name").fill("Ravi (demo)");
  await page.getByLabel("Email address").fill(`client-${randomUUID()}@example.com`);
  await page.getByRole("button", { name: "Create invite" }).click();
  const link = await page.getByLabel("Invite link (shown only now)").inputValue();

  await page.getByRole("button", { name: "Revoke invite for Ravi (demo)" }).click();
  await expect(page.getByRole("region", { name: "Invites" })).toContainText("Revoked");

  await page.goto(link);
  await expect(page.getByRole("heading", { name: /no longer works/ })).toBeVisible();
});
