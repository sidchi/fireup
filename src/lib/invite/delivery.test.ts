import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { createWhatsAppCodeSender, inviteEmail, whatsAppShareUrl } from "./delivery";

describe("WhatsApp code sender", () => {
  it("writes to the outbox locally", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "fireup-wa-"));
    await createWhatsAppCodeSender({ EMAIL_OUTBOX_DIR: dir }).sendCode("+12025550143", "012345");

    const [file] = await readdir(dir);
    expect(JSON.parse(await readFile(path.join(dir, file!), "utf8"))).toEqual({
      channel: "WHATSAPP",
      to: "+12025550143",
      code: "012345",
    });
    await rm(dir, { recursive: true });
  });

  it("refuses to simulate on a deployment", async () => {
    const sender = createWhatsAppCodeSender({ VERCEL: "1", NODE_ENV: "production" });
    await expect(sender.sendCode("+12025550143", "012345")).rejects.toThrow(/not configured/);
  });
});

describe("invite messages", () => {
  it("escapes the business name in HTML", () => {
    const email = inviteEmail("a@example.com", "<b>Fit & Co</b>", "https://app.test/invite/t");
    expect(email.html).toContain("&lt;b&gt;Fit &amp; Co&lt;/b&gt;");
    expect(email.html).not.toContain("<b>");
  });

  it("builds a click-to-chat link with the text encoded", () => {
    expect(whatsAppShareUrl("+12025550143", "Join: https://app.test/invite/t")).toBe(
      "https://wa.me/12025550143?text=Join%3A%20https%3A%2F%2Fapp.test%2Finvite%2Ft",
    );
  });
});
