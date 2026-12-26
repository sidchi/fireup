/**
 * Meta's WhatsApp Cloud API, classified for the queue.
 * https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes
 *
 * Files are uploaded to Meta and sent by id. The API also accepts a public link, which would
 * mean putting a client's plan on a URL anyone could open.
 */
import { type ChannelProvider, type FailureKind, type MediaFile, ProviderError } from "../provider";
import type { MediaSource } from "./media";
import { TEMPLATE_LANGUAGE, isWhatsAppImage } from "./templates";

export const DEFAULT_API_VERSION = "v27.0";
/** An upload and a send together stay well inside the worker's lease. */
const TIMEOUT_MS = 15_000;

export type CloudConfig = {
  accessToken: string;
  phoneNumberId: string;
  apiVersion?: string;
  fetch?: typeof fetch;
};

/**
 * Not accepted, and worth trying again: throttling, outages, and anything wrong with our own
 * account, token or templates, which waits for someone to fix it.
 */
const TRANSIENT_CODES = new Set([
  0, 2, 3, 4, 10, 33, 190, 368, 80007, 130429, 131005, 131016, 131031, 131042, 131045, 131048,
  131056, 131057, 132001, 132015, 132016, 133004, 133010,
]);
/** Meta's "something went wrong": it does not say whether the message was taken. */
const UNKNOWN_CODES = new Set([1, 131000]);

function classify(status: number, code: number | null): FailureKind {
  if (code !== null) {
    if (TRANSIENT_CODES.has(code) || (code >= 200 && code < 300)) return "transient";
    if (UNKNOWN_CODES.has(code)) return "unknown";
  }
  if (status === 429) return "transient";
  if (status === 408 || status >= 500) return "unknown";
  return "permanent";
}

/** Only the numeric code is read: Meta's messages can quote the number or the content. */
async function failure(response: Response): Promise<ProviderError> {
  const body = (await response.json().catch(() => null)) as { error?: { code?: unknown } } | null;
  const code = typeof body?.error?.code === "number" ? body.error.code : null;
  const label = code === null ? `http-${response.status}` : `wa-${code}`;
  return new ProviderError(classify(response.status, code), label);
}

function graph(config: CloudConfig) {
  const { accessToken, phoneNumberId, apiVersion = DEFAULT_API_VERSION } = config;
  const request = config.fetch ?? fetch;
  return async (path: "messages" | "media", body: string | FormData): Promise<unknown> => {
    let response: Response;
    try {
      response = await request(
        `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/${path}`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            ...(typeof body === "string" && { "Content-Type": "application/json" }),
          },
          body,
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
    } catch {
      throw new ProviderError("unknown", "network");
    }
    if (!response.ok) throw await failure(response);
    return response.json().catch(() => null);
  };
}

async function upload(post: ReturnType<typeof graph>, media: MediaFile): Promise<string> {
  const form = new FormData();
  form.set("messaging_product", "whatsapp");
  form.set("type", media.contentType);
  form.set("file", new Blob([media.bytes], { type: media.contentType }), media.fileName);
  try {
    const { id } = ((await post("media", form)) ?? {}) as { id?: unknown };
    if (typeof id !== "string") throw new ProviderError("transient", "no-media-id");
    return id;
  } catch (error) {
    // Nothing has been sent to anyone yet, so an upload of unknown outcome is safe to repeat.
    if (error instanceof ProviderError && error.kind === "unknown") {
      throw new ProviderError("transient", `upload-${error.code}`);
    }
    throw error;
  }
}

async function sendMessage(
  post: ReturnType<typeof graph>,
  to: string,
  message: Record<string, unknown>,
): Promise<{ providerMessageId: string }> {
  const accepted = (await post(
    "messages",
    JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: to.replace(/^\+/, ""),
      ...message,
    }),
  )) as { messages?: { id?: unknown }[] } | null;
  const id = accepted?.messages?.[0]?.id;
  if (typeof id !== "string") throw new ProviderError("unknown", "no-message-id");
  return { providerMessageId: id };
}

const textParameters = (params: string[]) => params.map((text) => ({ type: "text", text }));

export function createCloudProvider(config: CloudConfig): ChannelProvider {
  const post = graph(config);
  return {
    // The API has no idempotency key: every accepted request is another message.
    idempotent: false,
    async send({ idempotencyKey, to, body, template, media }) {
      let file: { kind: "image" | "document"; value: Record<string, string> } | null = null;
      if (media) {
        const id = await upload(post, media);
        file = isWhatsAppImage(media.contentType)
          ? { kind: "image", value: { id } }
          : { kind: "document", value: { id, filename: media.fileName } };
      }

      let content: Record<string, unknown>;
      if (template) {
        const header = file && {
          type: "header",
          parameters: [{ type: file.kind, [file.kind]: file.value }],
        };
        content = {
          type: "template",
          template: {
            name: template.name,
            language: { code: template.language },
            components: [
              ...(header ? [header] : []),
              { type: "body", parameters: textParameters(template.params) },
            ],
          },
        };
      } else if (file) {
        content = { type: file.kind, [file.kind]: { ...file.value, caption: body } };
      } else {
        content = { type: "text", text: { body, preview_url: true } };
      }
      // Meta echoes this in status webhooks, which ties a report to its message even when the
      // response to this request never arrived.
      return sendMessage(post, to, { ...content, biz_opaque_callback_data: idempotencyKey });
    },
  };
}

/** One-time codes, through an authentication template. Sent at once, not queued. */
export function createCloudCodeSender(config: CloudConfig, templateName: string) {
  const post = graph(config);
  return {
    async sendCode(to: string, code: string): Promise<void> {
      await sendMessage(post, to, {
        type: "template",
        template: {
          name: templateName,
          language: { code: TEMPLATE_LANGUAGE },
          components: [
            { type: "body", parameters: textParameters([code]) },
            // The "copy code" button takes the code a second time.
            { type: "button", sub_type: "url", index: "0", parameters: textParameters([code]) },
          ],
        },
      });
    },
  };
}

/** Meta serves media from its own hosts. The token is never sent anywhere else. */
const MEDIA_HOSTS = [".facebook.com", ".fbsbx.com", ".fbcdn.net", ".whatsapp.net"];

const isMetaUrl = (value: string) => {
  try {
    const { protocol, hostname } = new URL(value);
    return protocol === "https:" && MEDIA_HOSTS.some((host) => hostname.endsWith(host));
  } catch {
    return false;
  }
};

/** Reads at most `maxBytes`, whatever the headers claim. */
async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body?.getReader();
  for (;;) {
    const { done, value } = (await reader?.read()) ?? { done: true, value: undefined };
    if (done || !value) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader?.cancel();
      throw new ProviderError("permanent", "too-large");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/**
 * Files clients send. Meta gives an id in the webhook; the id resolves to a short-lived URL,
 * which needs the same token.
 */
export function createCloudMediaSource(config: CloudConfig): MediaSource {
  const { accessToken, phoneNumberId, apiVersion = DEFAULT_API_VERSION } = config;
  const request = config.fetch ?? fetch;
  const get = async (url: string) => {
    let response: Response;
    try {
      response = await request(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new ProviderError("transient", "network");
    }
    if (!response.ok) throw await failure(response);
    return response;
  };

  return {
    async download(mediaId, maxBytes) {
      const id = encodeURIComponent(mediaId);
      const lookup = await get(
        `https://graph.facebook.com/${apiVersion}/${id}?phone_number_id=${phoneNumberId}`,
      );
      const { url } = ((await lookup.json().catch(() => null)) ?? {}) as { url?: unknown };
      if (typeof url !== "string" || !isMetaUrl(url)) {
        throw new ProviderError("transient", "no-media-url");
      }
      const file = await get(url);
      try {
        return await readCapped(file, maxBytes);
      } catch (error) {
        if (error instanceof ProviderError) throw error;
        throw new ProviderError("transient", "network");
      }
    },
  };
}
