import { createHmac, randomInt, randomUUID } from "node:crypto";

import { type APIRequestContext, expect, test } from "@playwright/test";

import { E2E_SECRET } from "./env";
import { latestMessage, signInNewTrainer } from "./helpers";

/** What Meta posts when a client writes, signed with the app secret. */
async function clientWrites(request: APIRequestContext, phone: string, text: string) {
  const data = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: {
              messages: [
                {
                  from: phone.slice(1),
                  id: `wamid.e2e.${randomUUID()}`,
                  timestamp: String(Math.floor(Date.now() / 1000)),
                  type: "text",
                  text: { body: text },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  const signature = `sha256=${createHmac("sha256", E2E_SECRET).update(data).digest("hex")}`;
  const response = await request.post("/api/webhooks/whatsapp", {
    headers: { "Content-Type": "application/json", "X-Hub-Signature-256": signature },
    data,
  });
  expect(response.status()).toBe(200);
}

test("a client's message reaches the trainer, who replies on WhatsApp", async ({
  page,
  browser,
  request,
}) => {
  const phone = `+1999${randomInt(1_000_000, 10_000_000)}`;
  await signInNewTrainer(page);
  await page.goto("/trainer/clients");
  await page.getByLabel("Client's name").fill("Meera (demo)");
  await page.getByLabel("WhatsApp number, with country code").fill(phone);
  await page.getByRole("button", { name: "Create invite" }).click();
  const link = await page.getByLabel("Invite link (shown only now)").inputValue();

  const context = await browser.newContext();
  const client = await context.newPage();
  await client.goto(link);
  await client.getByLabel(/by WhatsApp/).check();
  await client.getByRole("button", { name: "Send me a code" }).click();
  const codeField = client.getByLabel(`Code sent to ${phone}`);
  await expect(codeField).toBeVisible();
  await codeField.fill((await latestMessage(phone)).code!);
  await client.getByRole("button", { name: "Confirm" }).click();
  await expect(client.getByRole("heading", { name: "You're in" })).toBeVisible();
  await context.close();

  await clientWrites(request, phone, "Finished all three sets");

  await page.goto("/trainer");
  await page.getByRole("link", { name: "Inbox (1 unread)" }).click();
  const conversations = page.getByRole("list", { name: "Conversations" });
  await expect(conversations).toContainText("Finished all three sets");
  await conversations.getByRole("link", { name: "Meera (demo)" }).click();

  const messages = page.getByRole("list", { name: "Messages" });
  await expect(messages).toContainText("Finished all three sets");
  const form = page.getByRole("form", { name: "Reply" });
  await form.getByLabel("Message").fill("Brilliant work");
  await form.getByRole("button", { name: "Send" }).click();

  await expect(page.getByRole("status")).toHaveText("Sent.");
  await expect(messages).toContainText("Brilliant work");
  await expect(form.getByLabel("Message")).toHaveValue("");
  // The simulated WhatsApp message.
  await expect
    .poll(async () => (await latestMessage(phone)) as { body?: string })
    .toMatchObject({ body: "*Priya Fitness (demo)*\nBrilliant work" });

  // Seen, so no longer unread.
  await expect(async () => {
    await page.goto("/trainer");
    await expect(page.getByRole("link", { name: "Inbox", exact: true })).toBeVisible({
      timeout: 1000,
    });
  }).toPass();
});
