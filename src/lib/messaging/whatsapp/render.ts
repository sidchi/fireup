/**
 * A session plan as WhatsApp messages: the free-form text for an open window, and the variables
 * of the template for a closed one. Pure, like the email renderer: the result is stored with
 * the queued message.
 */
import { formatWhen } from "../format";
import { TEMPLATE_BODY_LIMIT, TEMPLATES } from "./templates";

/** The longest free-form text body the Cloud API accepts. */
export const TEXT_LIMIT = 4096;

export type PlanWhatsAppContent = {
  businessName: string;
  clientName: string;
  sessionTitle: string;
  startsAt: Date;
  /** The client's IANA zone. */
  timeZone: string;
  items: { title: string; details: string | null; videoUrl: string | null }[];
};

/** One line with single spaces, as a template variable must be. */
const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();

/** Cuts by code point, so a surrogate pair is never split, and marks that it cut. */
export function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  let kept = "";
  for (const char of value) {
    if (kept.length + char.length > max - 1) break;
    kept += char;
  }
  return `${kept.trimEnd()}…`;
}

/** A template variable: one line, never empty, at most `max` long. */
export const templateParam = (value: string, max: number) => truncate(oneLine(value) || "-", max);

export function renderPlanWhatsApp(content: PlanWhatsAppContent) {
  const { businessName, clientName, sessionTitle, items } = content;
  const when = formatWhen(content.startsAt, content.timeZone);

  const text = truncate(
    [
      `Hi ${clientName},`,
      `*${oneLine(sessionTitle)}*\n${when}`,
      ...items.map((item, i) =>
        [`${i + 1}. ${item.title}`, item.details, item.videoUrl].filter(Boolean).join("\n"),
      ),
      `${businessName}\nReply STOP to opt out.`,
    ].join("\n\n"),
    TEXT_LIMIT,
  );

  const params = [
    templateParam(clientName, 60),
    templateParam(sessionTitle, 80),
    templateParam(businessName, 60),
    templateParam(when, 60),
  ];
  // Whatever the fixed wording and the other variables leave goes to the exercises.
  const used = TEMPLATES.fireup_session_plan.body.length + params.join("").length;
  const summary = items
    .map((item, i) => {
      const details = item.details ? ` (${item.details})` : "";
      return `${i + 1}. ${item.title}${details}${item.videoUrl ? ` ${item.videoUrl}` : ""}`;
    })
    .join(" | ");
  params.push(templateParam(summary, TEMPLATE_BODY_LIMIT - used));

  return { text, template: { name: "fireup_session_plan", params } };
}
