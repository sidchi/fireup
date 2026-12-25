import { expect, test } from "@playwright/test";

import { acceptInvite, signInNewTrainer } from "./helpers";

test("a trainer composes a session for a client and attaches a file", async ({ page, browser }) => {
  await signInNewTrainer(page);

  await acceptInvite(page, browser, "Asha (demo)");

  await page.getByRole("link", { name: "Plans for Asha (demo)" }).click();
  await page.getByLabel("Plan title").fill("Foundations");
  await page.getByRole("button", { name: "Create plan" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Foundations" })).toBeVisible();

  await page.getByLabel("Session title").fill("Day A");
  await page.getByRole("button", { name: "Create session" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Day A" })).toBeVisible();

  await page.getByRole("form", { name: "Add a note" }).getByLabel("Note").fill("Warm up first");
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.getByRole("list", { name: "Session items" })).toContainText("Warm up first");

  const files = page.getByRole("region", { name: "Files" });
  const upload = async (name: string, content: string) => {
    await files
      .locator('input[type="file"]')
      .setInputFiles({ name, mimeType: "application/pdf", buffer: Buffer.from(content) });
    await files.getByRole("button", { name: "Upload file" }).click();
  };
  await upload("notes.pdf", "not really a PDF");
  await expect(files.getByRole("alert")).toContainText("Only PDF");

  await upload("warm up.pdf", "%PDF-1.7 synthetic");
  const href = await files.getByRole("link", { name: "warm up.pdf" }).getAttribute("href");
  const download = await page.request.get(href!);
  expect(download.headers()["content-type"]).toBe("application/pdf");
  expect(await download.text()).toBe("%PDF-1.7 synthetic");

  const stranger = await browser.newContext();
  expect((await stranger.request.get(new URL(href!, page.url()).href)).status()).toBe(401);
  await stranger.close();

  await files.getByRole("button", { name: "Remove warm up.pdf" }).click();
  await expect(files).toContainText("No files attached.");
});
