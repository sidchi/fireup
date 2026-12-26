/**
 * The templates this app sends. Each one must be created in WhatsApp Manager and approved with
 * exactly this name, language, header and body before it can be used; see docs/whatsapp.md.
 *
 * Meta's rules shape them: a variable cannot start or end the body, and its value cannot hold
 * line breaks, tabs or runs of spaces.
 */
export const TEMPLATE_LANGUAGE = "en";

export const TEMPLATES = {
  fireup_session_plan: {
    category: "UTILITY",
    header: null,
    body: "Hi {{1}}, here is your {{2}} plan from {{3}} for {{4}}: {{5}}\nReply to this message for the full plan, or reply STOP to opt out.",
  },
  fireup_plan_document: {
    category: "UTILITY",
    header: "DOCUMENT",
    body: "Your file for {{1}} from {{2}} is attached. Reply STOP to opt out.",
  },
  fireup_plan_image: {
    category: "UTILITY",
    header: "IMAGE",
    body: "Your picture for {{1}} from {{2}} is attached. Reply STOP to opt out.",
  },
} as const;

export type TemplateName = keyof typeof TEMPLATES;

/** Meta's ready-made one-time code template, with a "copy code" button. */
export const CODE_TEMPLATE = "fireup_code";

/** A template body, variables included, may not be longer than this. */
export const TEMPLATE_BODY_LIMIT = 1024;

/** WhatsApp shows only JPEG and PNG as images; anything else travels as a document. */
export const isWhatsAppImage = (contentType: string) =>
  contentType === "image/jpeg" || contentType === "image/png";
