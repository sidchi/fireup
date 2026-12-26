import { describe, expect, it, vi } from "vitest";

import type { OutboundMessage } from "../provider";
import { createCloudCodeSender, createCloudProvider } from "./cloud";

const message: OutboundMessage = {
  idempotencyKey: "occurrence:abc:WHATSAPP",
  to: "+447700900123",
  subject: null,
  body: "Squats",
  html: null,
  unsubscribeUrl: null,
  template: null,
  media: null,
};
const pdf = {
  bytes: new TextEncoder().encode("%PDF-1.7"),
  contentType: "application/pdf",
  fileName: "plan.pdf",
};

const reply =
  (status: number, body: unknown): typeof fetch =>
  async () =>
    new Response(JSON.stringify(body), { status });
const accepted = () => Response.json({ messages: [{ id: "wamid.1" }] });

const config = (request: typeof fetch) => ({
  accessToken: "test-token",
  phoneNumberId: "1000",
  apiVersion: "v99.0",
  fetch: request,
});

/** A fake Graph API that accepts uploads and messages, and records both. */
function graph() {
  return vi.fn<typeof fetch>(async (url) =>
    String(url).endsWith("/media") ? Response.json({ id: "media-1" }) : accepted(),
  );
}
const sentBody = (request: ReturnType<typeof graph>) =>
  JSON.parse(String(request.mock.calls.at(-1)![1]?.body));

describe("WhatsApp Cloud API provider", () => {
  it("sends free-form text, tagged with the idempotency key", async () => {
    const request = graph();

    const result = await createCloudProvider(config(request)).send(message);

    expect(result).toEqual({ providerMessageId: "wamid.1" });
    const [url, init] = request.mock.calls[0]!;
    expect(url).toBe("https://graph.facebook.com/v99.0/1000/messages");
    expect(init?.headers).toMatchObject({ Authorization: "Bearer test-token" });
    expect(sentBody(request)).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "447700900123",
      type: "text",
      text: { body: "Squats", preview_url: true },
      biz_opaque_callback_data: message.idempotencyKey,
    });
  });

  it("sends a template when given one, not the body", async () => {
    const request = graph();
    const template = { name: "fireup_session_plan", language: "en", params: ["Ravi", "Legs"] };

    await createCloudProvider(config(request)).send({ ...message, template });

    expect(sentBody(request)).toMatchObject({
      type: "template",
      template: {
        name: "fireup_session_plan",
        language: { code: "en" },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: "Ravi" },
              { type: "text", text: "Legs" },
            ],
          },
        ],
      },
    });
    expect(sentBody(request)).not.toHaveProperty("text");
  });

  it("uploads a file and sends it by id, never as a link", async () => {
    const request = graph();

    await createCloudProvider(config(request)).send({ ...message, media: pdf });

    const [url, init] = request.mock.calls[0]!;
    expect(url).toBe("https://graph.facebook.com/v99.0/1000/media");
    const form = init?.body as FormData;
    expect(form.get("type")).toBe("application/pdf");
    expect((form.get("file") as File).name).toBe("plan.pdf");
    expect(sentBody(request)).toMatchObject({
      type: "document",
      document: { id: "media-1", filename: "plan.pdf", caption: "Squats" },
    });
  });

  it("puts a file in the template header outside the window", async () => {
    const request = graph();
    const template = { name: "fireup_plan_image", language: "en", params: ["Legs", "Studio"] };
    const media = { ...pdf, contentType: "image/png", fileName: "form.png" };

    await createCloudProvider(config(request)).send({ ...message, template, media });

    expect(sentBody(request).template.components[0]).toEqual({
      type: "header",
      parameters: [{ type: "image", image: { id: "media-1" } }],
    });
  });

  it("sends a WebP picture as a document, which WhatsApp accepts", async () => {
    const request = graph();
    const media = { ...pdf, contentType: "image/webp", fileName: "form.webp" };

    await createCloudProvider(config(request)).send({ ...message, media });

    expect(sentBody(request).type).toBe("document");
  });

  it.each([
    [400, 130429, "transient"],
    [401, 190, "transient"],
    [403, 200, "transient"],
    [400, 132001, "transient"],
    [400, 131047, "permanent"],
    [400, 131026, "permanent"],
    [400, 100, "permanent"],
    [500, 131000, "unknown"],
    [500, 999999, "unknown"],
  ])("classifies HTTP %i code %i as %s", async (status, code, kind) => {
    const error = { code, message: `about ${message.to}` };

    const send = createCloudProvider(config(reply(status, { error }))).send(message);

    await expect(send).rejects.toMatchObject({ kind, code: `wa-${code}` });
    await expect(send).rejects.not.toThrow(/7700/);
  });

  it.each([
    ["a network failure", () => Promise.reject(new TypeError("fetch failed")), "network"],
    ["a success without an id", reply(200, {}), "no-message-id"],
    ["a gateway error", reply(502, "bad gateway"), "http-502"],
  ])("treats %s while sending as an unknown outcome", async (_, request, code) => {
    const send = createCloudProvider(config(request)).send(message);

    await expect(send).rejects.toMatchObject({ kind: "unknown", code });
  });

  it.each([
    ["a network failure", () => Promise.reject(new TypeError("fetch failed")), "upload-network"],
    ["a server error", reply(500, {}), "upload-http-500"],
    ["a success without an id", reply(200, {}), "no-media-id"],
  ])("retries after %s during an upload, as nothing was sent", async (_, request, code) => {
    const send = createCloudProvider(config(request)).send({ ...message, media: pdf });

    await expect(send).rejects.toMatchObject({ kind: "transient", code });
  });

  it("sends a one-time code through the authentication template", async () => {
    const request = graph();

    await createCloudCodeSender(config(request), "fireup_code").sendCode(message.to, "123456");

    expect(sentBody(request).template).toMatchObject({
      name: "fireup_code",
      components: [
        { type: "body", parameters: [{ type: "text", text: "123456" }] },
        {
          type: "button",
          sub_type: "url",
          index: "0",
          parameters: [{ type: "text", text: "123456" }],
        },
      ],
    });
  });
});
