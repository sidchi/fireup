import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Email, Mailer } from "./mailer";

/**
 * Development and test stand-in for a real provider: each email becomes a JSON file in `dir`.
 * Nothing leaves the machine.
 */
export function createOutboxMailer(dir: string): Mailer {
  return {
    async send(email: Email) {
      await mkdir(dir, { recursive: true });
      const file = path.join(dir, `${Date.now()}-${randomUUID()}.json`);
      // Sign-in links are credentials, so keep them private to this user.
      await writeFile(file, JSON.stringify(email, null, 2), { mode: 0o600 });
      console.warn(`Email written to ${file} (no provider configured)`);
    },
  };
}
