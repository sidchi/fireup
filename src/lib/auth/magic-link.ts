import type { EmailConfig } from "next-auth/providers/email";

import type { Email, Mailer } from "@/lib/mail/mailer";

export const MAGIC_LINK_MAX_AGE_SECONDS = 15 * 60;

/** Links one address may request per window, to stop the form being used to flood an inbox. */
export const MAGIC_LINK_LIMIT = { limit: 5, windowMs: 15 * 60 * 1000 } as const;

export function magicLinkEmail(to: string, url: string): Email {
  const minutes = MAGIC_LINK_MAX_AGE_SECONDS / 60;
  const intro = `Use this link to sign in to fireup. It works once and expires in ${minutes} minutes.`;
  const ignore = "If you did not ask for it, you can ignore this email.";
  return {
    to,
    subject: "Sign in to fireup",
    text: `${intro}\n\n${url}\n\n${ignore}\n`,
    html: `<p>${intro}</p><p><a href="${escapeAttribute(url)}">Sign in</a></p><p>${ignore}</p>`,
  };
}

function escapeAttribute(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}

/**
 * NextAuth's email provider, written out so that it sends through our Mailer. The stock one
 * imports nodemailer and SMTP whether or not they are used.
 */
export function magicLinkProvider(mailer: Mailer): EmailConfig {
  return {
    id: "email",
    type: "email",
    name: "Email",
    server: "",
    from: "",
    maxAge: MAGIC_LINK_MAX_AGE_SECONDS,
    options: {},
    async sendVerificationRequest({ identifier, url }) {
      await mailer.send(magicLinkEmail(identifier, url));
    },
  };
}
