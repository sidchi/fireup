/**
 * Plan emails through Resend's REST API, classified for the queue. `lib/mail/resend.ts` stays
 * separate: sign-in links and codes are sent immediately and never retried.
 */
import { type ChannelProvider, type FailureKind, ProviderError } from "../provider";

const RESEND_URL = "https://api.resend.com/emails";
/** Well inside the worker's lease. */
const TIMEOUT_MS = 10_000;

/** https://resend.com/docs/api-reference/errors */
function classify(status: number, name: string): FailureKind {
  // The key and domain are our configuration: the message waits for someone to fix it.
  if (status === 401 || status === 403 || status === 429) return "transient";
  // The first request with this key is still running.
  if (status === 409 && name === "concurrent_idempotent_requests") return "transient";
  if (status === 408 || status >= 500) return "unknown";
  return "permanent";
}

/** Resend's error name, such as "validation_error". Its free-text message is never read. */
async function errorName(response: Response): Promise<string> {
  const body = (await response.json().catch(() => null)) as { name?: unknown } | null;
  return typeof body?.name === "string" && /^[a-z_]{1,64}$/.test(body.name) ? body.name : "";
}

export function createResendProvider(options: {
  apiKey: string;
  from: string;
  fetch?: typeof fetch;
}): ChannelProvider {
  const { apiKey, from, fetch: request = fetch } = options;
  return {
    // Resend remembers an Idempotency-Key for 24 hours, longer than a message lives.
    idempotent: true,
    async send({ idempotencyKey, to, subject, body, html, unsubscribeUrl }) {
      let response: Response;
      try {
        response = await request(RESEND_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            "Idempotency-Key": idempotencyKey,
          },
          // A retry must be byte-identical, or Resend refuses the key.
          body: JSON.stringify({
            from,
            to: [to],
            subject: subject ?? "",
            text: body,
            ...(html && { html }),
            ...(unsubscribeUrl && {
              headers: {
                "List-Unsubscribe": `<${unsubscribeUrl}>`,
                "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
              },
            }),
          }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        throw new ProviderError("unknown", "network");
      }
      if (!response.ok) {
        const name = await errorName(response);
        const code = `http-${response.status}${name && `:${name}`}`;
        throw new ProviderError(classify(response.status, name), code);
      }
      const accepted = (await response.json().catch(() => null)) as { id?: unknown } | null;
      if (typeof accepted?.id !== "string") throw new ProviderError("unknown", "no-message-id");
      return { providerMessageId: accepted.id };
    },
  };
}
