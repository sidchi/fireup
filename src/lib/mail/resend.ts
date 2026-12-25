import type { Email, Mailer } from "./mailer";

const RESEND_URL = "https://api.resend.com/emails";
const TIMEOUT_MS = 10_000;

export class EmailDeliveryError extends Error {
  constructor(readonly status: number) {
    // No response body or recipient: errors end up in logs.
    super(`Email provider rejected the request with HTTP ${status}`);
    this.name = "EmailDeliveryError";
  }
}

/** Sends through Resend's REST API. No SDK: it is one request. */
export function createResendMailer(options: {
  apiKey: string;
  from: string;
  fetch?: typeof fetch;
}): Mailer {
  const { apiKey, from, fetch: request = fetch } = options;
  return {
    async send({ to, subject, text, html }: Email) {
      const response = await request(RESEND_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: [to], subject, text, html }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new EmailDeliveryError(response.status);
    },
  };
}
