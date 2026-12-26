import { describe, expect, it, vi } from "vitest";

import { createResendProvider } from "./resend";

const message = {
  idempotencyKey: "occurrence:abc:EMAIL",
  to: "asha.demo@example.com",
  subject: "Leg day",
  body: "Squats",
  html: "<p>Squats</p>",
  unsubscribeUrl: "https://app.example.com/api/unsubscribe/token",
  template: null,
  media: null,
};

const provider = (request: typeof fetch) =>
  createResendProvider({ apiKey: "test-key", from: "plans@example.com", fetch: request });

const reply = (status: number, body: unknown) => async () =>
  new Response(JSON.stringify(body), { status });

describe("Resend channel provider", () => {
  it("sends with the idempotency key and one-click unsubscribe headers", async () => {
    const request = vi.fn<typeof fetch>(reply(200, { id: "email-1" }));

    expect(await provider(request).send(message)).toEqual({ providerMessageId: "email-1" });

    const [url, init] = request.mock.calls[0]!;
    expect(url).toBe("https://api.resend.com/emails");
    expect(init?.headers).toMatchObject({
      Authorization: "Bearer test-key",
      "Idempotency-Key": message.idempotencyKey,
    });
    expect(JSON.parse(String(init?.body))).toEqual({
      from: "plans@example.com",
      to: [message.to],
      subject: "Leg day",
      text: "Squats",
      html: "<p>Squats</p>",
      headers: {
        "List-Unsubscribe": `<${message.unsubscribeUrl}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
    });
  });

  it.each([
    [429, "rate_limit_exceeded", "transient"],
    [401, "validation_error", "transient"],
    [403, "validation_error", "transient"],
    [409, "concurrent_idempotent_requests", "transient"],
    [409, "invalid_idempotent_request", "permanent"],
    [422, "missing_required_field", "permanent"],
    [500, "application_error", "unknown"],
    [503, "service_unavailable", "unknown"],
  ])("classifies HTTP %i %s as %s", async (status, name, kind) => {
    const send = provider(reply(status, { name, message: `about ${message.to}` })).send(message);

    await expect(send).rejects.toMatchObject({ kind, code: `http-${status}:${name}` });
    await expect(send).rejects.not.toThrow(/example\.com/);
  });

  it("does not store an error name that is not a plain identifier", async () => {
    const send = provider(reply(422, { name: message.to })).send(message);

    await expect(send).rejects.toMatchObject({ code: "http-422" });
  });

  it.each([
    ["a network failure", () => Promise.reject(new TypeError("fetch failed")), "network"],
    ["a success without an id", reply(200, {}), "no-message-id"],
  ])("treats %s as an unknown outcome", async (_, request, code) => {
    await expect(provider(request).send(message)).rejects.toMatchObject({ kind: "unknown", code });
  });
});
