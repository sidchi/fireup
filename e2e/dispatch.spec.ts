import { expect, test } from "@playwright/test";

import { E2E_SECRET } from "./env";

test("the dispatcher runs only for a caller with the secret", async ({ request }) => {
  const refused = await request.get("/api/cron/dispatch");
  expect(refused.status()).toBe(401);

  const response = await request.get("/api/cron/dispatch", {
    headers: { authorization: `Bearer ${E2E_SECRET}` },
  });
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ failed: [] });
});
