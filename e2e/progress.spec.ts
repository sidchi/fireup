import { expect, test } from "@playwright/test";

import { acceptInvite, requestLink, signInLink, signInNewTrainer } from "./helpers";

test("a client logs measurements and their trainer sees them beside their own", async ({
  page,
  browser,
}) => {
  await signInNewTrainer(page);
  const email = await acceptInvite(page, browser, "Ravi (demo)");

  const context = await browser.newContext();
  const client = await context.newPage();
  await client.goto("/signin?callbackUrl=%2Fclient");
  await requestLink(client, email);
  await client.goto(await signInLink(email));
  await client.getByRole("link", { name: "Your progress" }).click();

  const form = client.getByRole("form", { name: /^Log measurements/ });
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("alert")).toHaveText("Enter at least one measurement.");
  await form.getByLabel("Weight in kg").fill("72.5");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(client.getByRole("region", { name: "Weight" })).toContainText("72.5 kg");
  await expect(form.getByLabel("Weight in kg")).toHaveValue("");

  await page.getByRole("link", { name: "Progress of Ravi (demo)" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Progress of Ravi (demo)");
  const weight = page.getByRole("region", { name: "Weight" });
  await weight.getByText("All entries (1)").click();
  await expect(weight).toContainText("(by the client)");
  await expect(weight.getByRole("button", { name: /^Delete/ })).toHaveCount(0);

  const trainerForm = page.getByRole("form", { name: "Log measurements" });
  await trainerForm.getByLabel("Waist in cm").fill("84");
  await trainerForm.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("region", { name: "Waist" })).toContainText("84.0 cm");

  await client.reload();
  const waist = client.getByRole("region", { name: "Waist" });
  await waist.getByText("All entries (1)").click();
  await expect(waist).toContainText("(by your trainer)");
  await waist.getByRole("button", { name: /^Delete/ }).click();
  await expect(waist).toBeHidden();
  await context.close();
});
