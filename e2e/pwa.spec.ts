import { expect, test } from "@playwright/test";

test("home page links a manifest whose icons all load", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "fireup" })).toBeVisible();

  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  const manifest = await (await request.get(href!)).json();
  expect(manifest.display).toBe("standalone");

  for (const { src } of manifest.icons as { src: string }[]) {
    expect((await request.get(src)).status(), src).toBe(200);
  }
});

test("shows the styled offline page without a connection, then recovers", async ({
  page,
  context,
}) => {
  await page.goto("/");
  // `ready` resolves once a worker is active; clients.claim() then puts it in control.
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

  await context.setOffline(true);
  await page.goto("/somewhere");
  await expect(page.getByRole("heading", { name: "You're offline" })).toBeVisible();
  // The stylesheet came from the precache, not just the HTML.
  await expect(page.getByRole("link", { name: "Try again" })).toHaveCSS(
    "background-color",
    /^(?!rgba\(0, 0, 0, 0\)).+/,
  );
  await expect(page).toHaveURL(/\/somewhere$/);

  await context.setOffline(false);
  await page.getByRole("link", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "You're offline" })).toBeHidden();
});
