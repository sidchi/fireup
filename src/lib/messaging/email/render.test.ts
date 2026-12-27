import { describe, expect, it } from "vitest";

import { type PlanEmailContent, renderPlanEmail } from "./render";

const content: PlanEmailContent = {
  businessName: "Tara Fit",
  tagline: "Strength at home",
  brandColor: "#1d4ed8",
  clientName: "Asha",
  sessionTitle: "Leg day",
  startsAt: new Date("2026-03-02T01:30:00Z"),
  timeZone: "Asia/Kolkata",
  items: [
    {
      title: "Squat",
      details: "3 sets of 10\nSlow on the way down",
      videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    },
    { title: "Drink water", details: null, videoUrl: null },
  ],
  files: [{ name: "form guide.pdf", url: "https://app.example.com/signin?callbackUrl=x" }],
  unsubscribeUrl: "https://app.example.com/unsubscribe/token",
};

describe("plan email", () => {
  it("shows the session in the client's own time zone", () => {
    const { subject, text, html } = renderPlanEmail(content);

    expect(subject).toMatch(/^Leg day, Monday.+2 March.+07:00.+ from Tara Fit$/);
    for (const body of [text, html]) expect(body).toContain("07:00");
  });

  it("lists items, videos, files and the unsubscribe link in both versions", () => {
    const { text, html } = renderPlanEmail(content);

    for (const body of [text, html]) {
      for (const part of ["Squat", "Slow on the way down", "Drink water", "form guide.pdf"]) {
        expect(body).toContain(part);
      }
      expect(body).toContain("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
      expect(body).toContain(content.unsubscribeUrl);
    }
    expect(text).toContain("1. Squat\n3 sets of 10");
    expect(html).toContain("color:#1d4ed8");
  });

  it("is deterministic, so a retry is byte-identical", () => {
    expect(renderPlanEmail(content)).toEqual(renderPlanEmail(content));
  });

  it("escapes everything a trainer or client typed", () => {
    const attack = `"><img src=x onerror=alert(1)>`;
    const { html } = renderPlanEmail({
      ...content,
      businessName: attack,
      tagline: attack,
      clientName: attack,
      sessionTitle: attack,
      brandColor: attack,
      items: [{ title: attack, details: attack, videoUrl: null }],
      files: [{ name: attack, url: "https://app.example.com/f" }],
    });

    expect(html).not.toContain("<img");
    expect(html).toContain("&quot;&gt;&lt;img");
    expect(html).toContain("color:#c2410c");
  });

  it("keeps the subject on one line", () => {
    const { subject } = renderPlanEmail({ ...content, sessionTitle: "Legs\r\nBcc: x" });

    expect(subject).not.toMatch(/[\r\n]/);
  });
});
