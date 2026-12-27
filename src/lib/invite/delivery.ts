/**
 * What an invite sends: the link, and the one-time codes. Email goes through the Mailer. WhatsApp
 * codes go through `WhatsAppCodeSender`: the Cloud API when configured, a local simulator if not.
 */
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { DEFAULT_OUTBOX_DIR } from "@/lib/mail/create";
import type { Email, Mailer } from "@/lib/mail/mailer";
import { createCloudCodeSender } from "@/lib/messaging/whatsapp/cloud";
import { cloudConfig } from "@/lib/messaging/whatsapp/config";
import { CODE_TEMPLATE } from "@/lib/messaging/whatsapp/templates";

import { CODE_MAX_AGE_MS } from "./code";

export interface WhatsAppCodeSender {
  sendCode(to: string, code: string): Promise<void>;
}

/** Writes each code to a JSON file in `dir`. Nothing leaves the machine. */
export function createWhatsAppSimulator(dir: string): WhatsAppCodeSender {
  return {
    async sendCode(to, code) {
      await mkdir(dir, { recursive: true });
      const file = path.join(dir, `${Date.now()}-${randomUUID()}.json`);
      const message = { channel: "WHATSAPP", to, code };
      await writeFile(file, JSON.stringify(message, null, 2), { mode: 0o600 });
    },
  };
}

/** Like `createMailer`: the Cloud API when configured; the simulator never runs on a deployment. */
export function createWhatsAppCodeSender(
  env: Record<string, string | undefined>,
): WhatsAppCodeSender {
  const config = cloudConfig(env);
  if (config) return createCloudCodeSender(config, CODE_TEMPLATE);
  const dir = env.EMAIL_OUTBOX_DIR;
  if (!env.VERCEL && (dir || env.NODE_ENV !== "production")) {
    return createWhatsAppSimulator(dir || DEFAULT_OUTBOX_DIR);
  }
  return {
    async sendCode() {
      throw new Error("WhatsApp is not configured yet.");
    },
  };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function inviteText(businessName: string, url: string): string {
  return `${businessName} invited you to get your plans on fireup. Accept here: ${url}`;
}

export function inviteEmail(to: string, businessName: string, url: string): Email {
  const intro = `${businessName} invited you to get your workout and meal plans on fireup.`;
  const ignore = "If you were not expecting this, you can ignore it. Nothing else will be sent.";
  return {
    to,
    subject: `${businessName} invited you to fireup`,
    text: `${intro}\n\n${url}\n\n${ignore}\n`,
    html: `<p>${escapeHtml(intro)}</p><p><a href="${escapeHtml(url)}">Accept the invite</a></p><p>${ignore}</p>`,
  };
}

export function codeEmail(to: string, code: string): Email {
  const text = `Your fireup code is ${code}. It expires in ${CODE_MAX_AGE_MS / 60_000} minutes.`;
  return { to, subject: "Your fireup code", text: `${text}\n`, html: `<p>${text}</p>` };
}

/**
 * A click-to-chat link: the trainer sends the invite from their own WhatsApp. The platform must
 * not message someone who has not consented yet.
 */
export function whatsAppShareUrl(phone: string, text: string): string {
  return `https://wa.me/${phone.replace("+", "")}?text=${encodeURIComponent(text)}`;
}

export type Senders = { mailer: Mailer; whatsApp: WhatsAppCodeSender };
