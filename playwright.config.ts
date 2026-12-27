import { tmpdir } from "node:os";
import path from "node:path";

import { defineConfig, devices } from "@playwright/test";

import { E2E_ADMIN_EMAIL, E2E_OUTBOX_DIR, E2E_SECRET } from "./e2e/env";

const PORT = 3100;
const isCI = Boolean(process.env.CI);

/**
 * Runs against a production build (`next start`), which is what people get and the only mode
 * that registers the service worker. Run `npm run build` first.
 */
export default defineConfig({
  testDir: "./e2e",
  outputDir: "./e2e/.results",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? [["github"], ["html", { outputFolder: "e2e/.report", open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `npx prisma migrate deploy && npx next start --port ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    // A new database for every run and an outbox instead of email: nothing is sent, and no
    // existing database is touched.
    env: {
      DATABASE_URL: `file:${path.join(tmpdir(), `fireup-e2e-${Date.now()}.db`)}`,
      NEXTAUTH_URL: `http://localhost:${PORT}`,
      NEXTAUTH_SECRET: E2E_SECRET,
      EMAIL_OUTBOX_DIR: E2E_OUTBOX_DIR,
      // Lets a spec play a client writing on WhatsApp.
      WHATSAPP_APP_SECRET: E2E_SECRET,
      ADMIN_EMAILS: E2E_ADMIN_EMAIL,
      CRON_SECRET: E2E_SECRET,
      // A production build simulates payments only when told where to keep them.
      BILLING_SIMULATOR_DIR: path.join(tmpdir(), "fireup-e2e-billing"),
      FILE_STORE_DIR: path.join(tmpdir(), "fireup-e2e-files"),
      // No calls to YouTube from tests.
      VIDEO_LOOKUP: "simulate",
    },
  },
});
