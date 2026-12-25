import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createMailer } from "./create";
import { createResendMailer, EmailDeliveryError } from "./resend";

const email = { to: "asha.demo@example.com", subject: "Hi", text: "text", html: "<p>html</p>" };

describe("Resend mailer", () => {
  it("posts the message with the API key", async () => {
    const request = vi.fn<typeof fetch>(async () => new Response("{}"));
    await createResendMailer({ apiKey: "test-key", from: "a@example.com", fetch: request }).send(
      email,
    );

    const [url, init] = request.mock.calls[0]!;
    expect(url).toBe("https://api.resend.com/emails");
    expect(init?.headers).toMatchObject({ Authorization: "Bearer test-key" });
    expect(JSON.parse(String(init?.body))).toMatchObject({
      from: "a@example.com",
      to: [email.to],
      subject: "Hi",
    });
  });

  it("reports a rejection without leaking the recipient or provider response", async () => {
    const request = async () => new Response(`no such user ${email.to}`, { status: 422 });
    const send = createResendMailer({ apiKey: "k", from: "f", fetch: request }).send(email);

    await expect(send).rejects.toBeInstanceOf(EmailDeliveryError);
    await expect(send).rejects.not.toThrow(/example\.com/);
  });
});

describe("createMailer", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "fireup-outbox-"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("writes to the outbox when no provider is configured", async () => {
    await createMailer({ EMAIL_OUTBOX_DIR: dir, NODE_ENV: "production" }).send(email);

    const [file] = readdirSync(dir);
    expect(JSON.parse(readFileSync(path.join(dir, file!), "utf8"))).toEqual(email);
  });

  it.each([
    ["a production server", { NODE_ENV: "production" }],
    ["Vercel, even with an outbox set", { VERCEL: "1", EMAIL_OUTBOX_DIR: "unused" }],
  ])("refuses to pretend to send on %s", async (_, env) => {
    await expect(createMailer(env).send(email)).rejects.toThrow(/not configured/);
  });
});
