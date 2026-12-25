import type { Mailer } from "./mailer";
import { createOutboxMailer } from "./outbox";
import { createResendMailer } from "./resend";

export const DEFAULT_OUTBOX_DIR = ".outbox";

/**
 * Picks the provider from the environment. A deployment without one fails loudly instead of
 * silently writing sign-in links to a disk nobody reads.
 */
export function createMailer(env: Record<string, string | undefined>): Mailer {
  const { RESEND_API_KEY: apiKey, EMAIL_FROM: from, EMAIL_OUTBOX_DIR: dir } = env;
  if (apiKey && from) return createResendMailer({ apiKey, from });
  // An explicit outbox also covers `next start` in end-to-end tests, but never a deployment.
  if (!env.VERCEL && (dir || env.NODE_ENV !== "production")) {
    return createOutboxMailer(dir || DEFAULT_OUTBOX_DIR);
  }
  return {
    async send() {
      throw new Error("Email is not configured: set RESEND_API_KEY and EMAIL_FROM.");
    },
  };
}
