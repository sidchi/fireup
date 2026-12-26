/**
 * The plan email, as plain text and HTML. A pure function of its input: the result is stored
 * with the queued message, so retries send exactly what was first composed.
 */
export type PlanEmailContent = {
  businessName: string;
  tagline: string | null;
  brandColor: string;
  clientName: string;
  sessionTitle: string;
  startsAt: Date;
  /** The client's IANA zone. */
  timeZone: string;
  items: { title: string; details: string | null; videoUrl: string | null }[];
  files: { name: string; url: string }[];
  unsubscribeUrl: string;
};

export type RenderedEmail = { subject: string; text: string; html: string };

const ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => ENTITIES[c]!);

/** A header value must be one line. */
const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();

function formatWhen(startsAt: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
    timeZoneName: "short",
  }).format(startsAt);
}

export function renderPlanEmail(content: PlanEmailContent): RenderedEmail {
  const { businessName, tagline, clientName, sessionTitle, items, files, unsubscribeUrl } = content;
  const when = formatWhen(content.startsAt, content.timeZone);
  const footer = `You are receiving this because you agreed to get plans from ${businessName}.`;
  // Also checked on save; re-checked because it goes into a style attribute.
  const color = /^#[0-9a-f]{6}$/i.test(content.brandColor) ? content.brandColor : "#c2410c";

  const text = [
    `Hi ${clientName},`,
    `${sessionTitle}\n${when}`,
    ...items.map((item, i) =>
      [`${i + 1}. ${item.title}`, item.details, item.videoUrl && `Video: ${item.videoUrl}`]
        .filter(Boolean)
        .join("\n"),
    ),
    ...(files.length
      ? [`Files (sign in to open):\n${files.map((f) => `- ${f.name}: ${f.url}`).join("\n")}`]
      : []),
    [businessName, tagline].filter(Boolean).join("\n"),
    `${footer}\nUnsubscribe: ${unsubscribeUrl}`,
  ].join("\n\n");

  const e = escapeHtml;
  const link = (url: string, label: string) =>
    `<a href="${e(url)}" style="color:${color}">${e(label)}</a>`;
  const paragraph = (value: string) => `<p style="white-space:pre-line">${e(value)}</p>`;

  // Inline styles and a single column: what mail clients reliably render.
  const html = [
    `<!doctype html><html lang="en"><body style="margin:0;padding:16px;font-family:sans-serif;color:#171717">`,
    `<div style="max-width:560px;margin:0 auto">`,
    `<p style="color:${color};font-weight:bold;font-size:20px;margin-bottom:0">${e(businessName)}</p>`,
    tagline ? `<p style="margin-top:4px;color:#525252">${e(tagline)}</p>` : "",
    `<p>Hi ${e(clientName)},</p>`,
    `<h1 style="font-size:18px;margin-bottom:0">${e(sessionTitle)}</h1>`,
    `<p style="margin-top:4px">${e(when)}</p>`,
    items.length
      ? `<ol>${items
          .map((item) =>
            [
              `<li style="margin-bottom:12px"><strong>${e(item.title)}</strong>`,
              item.details ? paragraph(item.details) : "",
              item.videoUrl
                ? `<div>${link(item.videoUrl, `Watch video: ${item.title}`)}</div>`
                : "",
              `</li>`,
            ].join(""),
          )
          .join("")}</ol>`
      : "",
    files.length
      ? `<p>Files (sign in to open):</p><ul>${files.map((f) => `<li>${link(f.url, f.name)}</li>`).join("")}</ul>`
      : "",
    `<hr style="border:none;border-top:1px solid #e5e5e5">`,
    `<p style="font-size:12px;color:#525252">${e(footer)} ${link(unsubscribeUrl, "Unsubscribe")}</p>`,
    `</div></body></html>`,
  ].join("");

  return { subject: oneLine(`${sessionTitle}, ${when} from ${businessName}`), text, html };
}
