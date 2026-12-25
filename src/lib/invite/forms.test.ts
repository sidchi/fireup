import { describe, expect, it } from "vitest";

import { parseClaimForm, parseInviteForm } from "./forms";

const EMAIL = "asha@example.com";
const PHONE = "+12025550143";

describe("parseInviteForm", () => {
  it("needs a name and at least one address", () => {
    const parsed = parseInviteForm({});
    expect(parsed).toMatchObject({ ok: false, errors: { name: expect.any(String) } });
    expect(parsed).toHaveProperty("errors.email");
  });

  it("accepts a number alone", () => {
    expect(parseInviteForm({ name: " Asha ", phone: "+1 202 555 0143" })).toEqual({
      ok: true,
      value: { name: "Asha", email: null, phone: PHONE },
    });
  });

  it("explains a number without a country code", () => {
    expect(parseInviteForm({ name: "Asha", phone: "2025550143" })).toMatchObject({
      ok: false,
      errors: { phone: expect.stringContaining("country code") },
    });
  });
});

describe("parseClaimForm", () => {
  const values = { name: "Asha", timeZone: "Asia/Kolkata", email: EMAIL, phone: PHONE };

  it("records consent per channel, only where ticked", () => {
    expect(parseClaimForm({ ...values, "consent.WHATSAPP": "on" })).toMatchObject({
      ok: true,
      value: {
        channels: [
          { type: "EMAIL", address: EMAIL, consented: false },
          { type: "WHATSAPP", address: PHONE, consented: true },
        ],
      },
    });
  });

  it("needs consent for at least one channel", () => {
    expect(parseClaimForm(values)).toMatchObject({
      ok: false,
      errors: { consent: expect.any(String) },
    });
  });

  it("ignores consent for an address that was not given", () => {
    const parsed = parseClaimForm({ ...values, phone: "", "consent.WHATSAPP": "on" });
    expect(parsed).toHaveProperty("errors.consent");
  });

  it("rejects an unknown time zone", () => {
    expect(
      parseClaimForm({ ...values, timeZone: "Mars/Olympus", "consent.EMAIL": "on" }),
    ).toHaveProperty("errors.timeZone");
  });
});
