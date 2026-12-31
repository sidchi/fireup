import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { type Browser, expect, type Page } from "@playwright/test";

import { E2E_OUTBOX_DIR } from "./env";

/** An email, or a simulated WhatsApp code. */
type OutboxMessage = {
  to: string;
  text?: string;
  code?: string;
  push?: { body: string; url: string };
};

/** The message most recently "sent" to `address`. */
export async function latestMessage(address: string): Promise<OutboxMessage> {
  let found: OutboxMessage | undefined;
  await expect
    .poll(async () => {
      const files = (await readdir(E2E_OUTBOX_DIR).catch(() => [])).sort().reverse();
      for (const file of files) {
        const message = JSON.parse(await readFile(path.join(E2E_OUTBOX_DIR, file), "utf8"));
        if (message.to === address) return (found = message);
      }
    })
    .toBeTruthy();
  return found!;
}

/** The sign-in link most recently "sent" to `address`. */
export async function signInLink(address: string): Promise<string> {
  return (await latestMessage(address)).text!.match(/https?:\/\/\S+/)![0];
}

export async function requestLink(page: Page, address: string) {
  await page.getByLabel("Email address").fill(address);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
}

/** Signs up and completes onboarding, ending on the trainer home page. Resolves to the address. */
export async function signInNewTrainer(page: Page) {
  const address = `trainer-${randomUUID()}@example.com`;
  await page.goto("/signin?callbackUrl=%2Ftrainer");
  await requestLink(page, address);
  await page.goto(await signInLink(address));
  await page.getByLabel("Business name").fill("Priya Fitness (demo)");
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page.getByRole("region", { name: "Your profile" })).toBeVisible();
  return address;
}

/**
 * Invites a new client by email, accepts in a separate browser, and returns to the list.
 * Resolves to the client's address.
 */
export async function acceptInvite(page: Page, browser: Browser, name: string) {
  const email = `client-${randomUUID()}@example.com`;
  await page.goto("/trainer/clients");
  await page.getByLabel("Client's name").fill(name);
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Create invite" }).click();
  const link = await page.getByLabel("Invite link (shown only now)").inputValue();

  const context = await browser.newContext();
  const client = await context.newPage();
  await client.goto(link);
  await client.getByLabel(/by email/).check();
  await client.getByRole("button", { name: "Send me a code" }).click();
  const codeField = client.getByLabel(`Code sent to ${email}`);
  await expect(codeField).toBeVisible();
  await codeField.fill((await latestMessage(email)).text!.match(/\b\d{6}\b/)![0]);
  await client.getByRole("button", { name: "Confirm" }).click();
  await expect(client.getByRole("heading", { name: "You're in" })).toBeVisible();
  await context.close();
  await page.reload();
  return email;
}
