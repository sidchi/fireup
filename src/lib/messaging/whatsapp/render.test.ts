import { describe, expect, it } from "vitest";

import { renderPlanWhatsApp, TEXT_LIMIT, truncate } from "./render";
import { TEMPLATE_BODY_LIMIT, TEMPLATES } from "./templates";

const content = {
  businessName: "Asha Demo Fitness",
  clientName: "Ravi",
  sessionTitle: "Leg day",
  startsAt: new Date("2026-03-02T01:30:00Z"),
  timeZone: "Asia/Kolkata",
  items: [
    { title: "Squats", details: "3 x 8\nslow", videoUrl: "https://youtu.be/abc" },
    { title: "Stretch", details: null, videoUrl: null },
  ],
};

/** The body a template variable list produces, as WhatsApp would show it. */
const filled = (params: string[]) =>
  TEMPLATES.fireup_session_plan.body.replace(/\{\{(\d)\}\}/g, (_, i) => params[Number(i) - 1]!);

describe("WhatsApp plan rendering", () => {
  it("writes the whole plan as free-form text, in the client's time zone", () => {
    const { text } = renderPlanWhatsApp(content);

    expect(text).toContain("*Leg day*\nMonday 2 March at 07:00 GMT+5:30");
    expect(text).toContain("1. Squats\n3 x 8\nslow\nhttps://youtu.be/abc\n\n2. Stretch");
    expect(text).toMatch(/Asha Demo Fitness\nReply STOP to opt out\.$/);
  });

  it("fills the template with single-line variables", () => {
    const { template } = renderPlanWhatsApp(content);

    expect(template.name).toBe("fireup_session_plan");
    expect(template.params).toEqual([
      "Ravi",
      "Leg day",
      "Asha Demo Fitness",
      "Monday 2 March at 07:00 GMT+5:30",
      "1. Squats (3 x 8 slow) https://youtu.be/abc | 2. Stretch",
    ]);
  });

  it("never sends an empty variable", () => {
    const { template } = renderPlanWhatsApp({ ...content, items: [] });

    expect(template.params.at(-1)).toBe("-");
  });

  it("keeps a very long plan within both of Meta's limits", () => {
    const long = "very long ".repeat(100);
    const items = Array.from({ length: 50 }, () => ({
      title: long,
      details: long,
      videoUrl: null,
    }));

    const { text, template } = renderPlanWhatsApp({
      ...content,
      clientName: long,
      sessionTitle: long,
      items,
    });

    expect(text.length).toBeLessThanOrEqual(TEXT_LIMIT);
    expect(filled(template.params).length).toBeLessThanOrEqual(TEMPLATE_BODY_LIMIT);
    expect(template.params.every((value) => !/\n|\t| {2}/.test(value))).toBe(true);
  });

  it("does not split an emoji when cutting", () => {
    expect(truncate("ab🏋️cd", 4)).toBe("ab…");
    expect(truncate("abcd", 4)).toBe("abcd");
  });
});
