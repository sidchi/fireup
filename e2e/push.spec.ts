import { randomUUID } from "node:crypto";

import { type BrowserContext, expect, test } from "@playwright/test";

import { latestMessage, signInNewTrainer } from "./helpers";

/**
 * Headless Chromium has no push service, so the browser's side is stood in for: the page gets a
 * subscription to a made-up endpoint. The server is real and writes to the outbox.
 */
async function fakePushService(context: BrowserContext, endpoint: string) {
  await context.addInitScript((endpoint: string) => {
    // Kept in storage, as a real browser keeps its subscription across page loads.
    const STORED = "e2e.subscribed";
    Object.defineProperty(Notification, "permission", {
      get: () => (localStorage.getItem(STORED) ? "granted" : "default"),
    });
    Notification.requestPermission = async () => "granted";
    const bytes = (length: number, first: number) =>
      btoa(String.fromCharCode(first, ...new Array(length - 1).fill(1)))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=/g, "");
    let key: ArrayBuffer | null = null;
    const subscription = () =>
      ({
        endpoint,
        options: { applicationServerKey: key },
        toJSON: () => ({ endpoint, keys: { p256dh: bytes(65, 4), auth: bytes(16, 2) } }),
        unsubscribe: async () => (localStorage.removeItem(STORED), true),
      }) as unknown as PushSubscription;
    PushManager.prototype.getSubscription = async () =>
      localStorage.getItem(STORED) ? subscription() : null;
    PushManager.prototype.subscribe = async (options) => {
      key = (options!.applicationServerKey as Uint8Array).buffer as ArrayBuffer;
      localStorage.setItem(STORED, "1");
      return subscription();
    };
  }, endpoint);
}

test("a trainer turns on notifications and hears of a client's message", async ({
  page,
  context,
  browser,
}) => {
  const endpoint = `https://fcm.googleapis.com/fcm/send/e2e-${randomUUID()}`;
  await fakePushService(context, endpoint);
  await signInNewTrainer(page);

  await page.getByRole("button", { name: "Turn on notifications" }).click();
  await expect(page.getByText("On for this device.")).toBeVisible();

  const name = "Meera (demo)";
  const email = `client-${randomUUID()}@example.com`;
  await page.goto("/trainer/clients");
  await page.getByLabel("Client's name").fill(name);
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Create invite" }).click();
  const link = await page.getByLabel("Invite link (shown only now)").inputValue();

  const other = await browser.newContext();
  const client = await other.newPage();
  await client.goto(link);
  await client.getByLabel(/by email/).check();
  await client.getByRole("button", { name: "Send me a code" }).click();
  const codeField = client.getByLabel(`Code sent to ${email}`);
  await expect(codeField).toBeVisible();
  await codeField.fill((await latestMessage(email)).text!.match(/\b\d{6}\b/)![0]);
  await client.getByRole("button", { name: "Confirm" }).click();
  await expect(client.getByRole("heading", { name: "You're in" })).toBeVisible();

  // The client signs in and writes from the app.
  await client.goto("/signin?callbackUrl=%2Fclient");
  await client.getByLabel("Email address").fill(email);
  await client.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(client.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await expect
    .poll(async () => (await latestMessage(email)).text)
    .toContain("/api/auth/callback/email");
  await client.goto((await latestMessage(email)).text!.match(/https?:\/\/\S+/)![0]);
  const form = client.getByRole("form", { name: "Message" });
  await form.getByLabel("Your message").fill("Finished all three sets");
  await form.getByRole("button", { name: "Send" }).click();
  await expect(client.getByRole("status")).toHaveText("Sent.");
  await other.close();

  await expect
    .poll(async () => (await latestMessage(endpoint)).push)
    .toMatchObject({
      body: "A client has sent you a message.",
      url: expect.stringMatching(/^\/trainer\/inbox\//),
    });

  await page.goto("/trainer");
  await page.getByRole("button", { name: "Turn off notifications" }).click();
  await expect(page.getByRole("button", { name: "Turn on notifications" })).toBeVisible();
});
