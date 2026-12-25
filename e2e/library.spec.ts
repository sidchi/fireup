import { expect, test } from "@playwright/test";

import { signInNewTrainer } from "./helpers";

test("a trainer builds a library and a template from it", async ({ page }) => {
  // Thumbnails are the one thing the browser would fetch from outside.
  await page.route("https://i.ytimg.com/**", (route) => route.abort());
  await signInNewTrainer(page);
  await page.getByRole("link", { name: "Content library" }).click();

  const add = page.getByRole("form", { name: "Add an exercise" });
  await add.getByLabel("Name").fill("Goblet squat");
  await add.getByLabel(/Sets/).fill("3");
  await add.getByLabel(/Reps/).fill("10");
  await add.getByLabel(/YouTube link/).fill("https://example.com/video");
  await add.getByRole("button", { name: "Add exercise" }).click();
  await expect(add.getByText("Paste a link to a YouTube video.")).toBeVisible();
  await expect(add.getByLabel("Name")).toHaveValue("Goblet squat");

  await add.getByLabel(/YouTube link/).fill("youtu.be/abcdefghijk");
  await add.getByRole("button", { name: "Add exercise" }).click();
  const exercises = page.getByRole("list", { name: "Your exercises" });
  await expect(exercises).toContainText("3 × 10");
  await expect(exercises.getByRole("link", { name: /Demo video abcdefghijk/ })).toHaveAttribute(
    "href",
    "https://www.youtube.com/watch?v=abcdefghijk",
  );
  await expect(add.getByLabel("Name")).toHaveValue("");

  await page.getByRole("link", { name: "Food items" }).click();
  // Scoped to its form, so it waits for the new page rather than filling the old one.
  const addFood = page.getByRole("form", { name: "Add a food item" });
  await addFood.getByLabel("Name").fill("Poha");
  await addFood.getByLabel("Serving size").fill("1 bowl");
  await addFood.getByRole("button", { name: "Add food item" }).click();
  await expect(page.getByRole("list", { name: "Your food items" })).toContainText("Poha");

  await page.getByRole("link", { name: "Templates" }).click();
  await page.getByLabel("Template name").fill("Day A");
  await page.getByRole("button", { name: "Create template" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Day A" })).toBeVisible();

  const items = page.getByRole("list", { name: "Template items" }).getByRole("listitem");
  const pick = page.getByLabel("Exercise or food item");
  await pick.selectOption({ label: "Goblet squat" });
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(items).toHaveCount(1);
  await pick.selectOption({ label: "Poha (food)" });
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(items).toHaveCount(2);
  await page.getByRole("button", { name: "Up Poha" }).click();
  await expect(items.first()).toContainText("Poha");

  await page.getByRole("link", { name: "Exercises" }).click();
  await page.getByRole("link", { name: "Goblet squat", exact: true }).click();
  await page.getByRole("button", { name: "Delete exercise" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "A template uses" })).toBeVisible();
});
