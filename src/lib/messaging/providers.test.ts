import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createChannelProviders } from "./create";

const message = {
  idempotencyKey: "k1",
  to: "+447700900000",
  subject: null,
  body: "Plan",
  html: null,
  unsubscribeUrl: null,
  template: null,
  media: null,
};

describe("channel providers", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "fireup-messaging-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("simulates an idempotent email provider and a WhatsApp one that is not", async () => {
    const { EMAIL, WHATSAPP } = createChannelProviders({ EMAIL_OUTBOX_DIR: dir });

    const emails = [await EMAIL.send(message), await EMAIL.send(message)];
    const texts = [await WHATSAPP.send(message), await WHATSAPP.send(message)];

    expect([EMAIL.idempotent, WHATSAPP.idempotent]).toEqual([true, false]);
    expect(emails[0]).toEqual(emails[1]);
    expect(texts[0]).not.toEqual(texts[1]);
    expect(readdirSync(dir)).toHaveLength(3);
    const file = path.join(dir, `${emails[0]!.providerMessageId}.json`);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ channel: "EMAIL", ...message });
  });

  it("sends email through Resend once it is configured, even on a deployment", () => {
    const { EMAIL } = createChannelProviders({
      VERCEL: "1",
      RESEND_API_KEY: "test-key",
      EMAIL_FROM: "plans@example.com",
    });

    expect(EMAIL.idempotent).toBe(true);
  });

  it("uses the Cloud API once it is configured, even on a deployment", () => {
    const { WHATSAPP } = createChannelProviders({
      VERCEL: "1",
      WHATSAPP_ACCESS_TOKEN: "test-token",
      WHATSAPP_PHONE_NUMBER_ID: "1000",
    });

    expect(WHATSAPP.idempotent).toBe(false);
  });

  it("records a file's size in the simulator, not its bytes", async () => {
    const { WHATSAPP } = createChannelProviders({ EMAIL_OUTBOX_DIR: dir });
    const media = { bytes: new Uint8Array(8), contentType: "application/pdf", fileName: "a.pdf" };

    const { providerMessageId } = await WHATSAPP.send({ ...message, media });

    const file = path.join(dir, `${providerMessageId}.json`);
    expect(JSON.parse(readFileSync(file, "utf8")).media).toEqual({ ...media, bytes: 8 });
  });

  it.each([
    ["a production server", { NODE_ENV: "production" }],
    ["Vercel", { VERCEL: "1", EMAIL_OUTBOX_DIR: "unused" }],
  ])("never pretends to send on %s", async (_, env) => {
    for (const provider of Object.values(createChannelProviders(env))) {
      await expect(provider.send(message)).rejects.toMatchObject({
        kind: "transient",
        code: "not-configured",
      });
    }
  });
});
