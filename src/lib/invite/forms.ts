/** Server-side validation of the invite, details and code forms. */
import type { ChannelType } from "@/generated/prisma/enums";
import { parseEmail, parsePhone } from "@/lib/contact";
import { MAX_NAME_LENGTH } from "@/lib/trainer/profile-form";
import type { FormErrors, FormValues } from "@/lib/trainer/profile-form";
import { isTimeZone } from "@/lib/trainer/time-zone";

import type { NewInvite } from "./invites";

export type ClaimChannel = { type: ChannelType; address: string; consented: boolean };
export type ClaimInput = { name: string; timeZone: string; channels: ClaimChannel[] };

type Parsed<T> = { ok: true; value: T } | { ok: false; errors: FormErrors };

const PHONE_HINT = "Include the country code, e.g. +44 7700 900123.";

function reader(values: FormValues) {
  return (name: string) => (Object.hasOwn(values, name) ? values[name]!.trim() : "");
}

/** Name and addresses, shared by both forms. */
function parseContact(values: FormValues, errors: FormErrors): NewInvite {
  const field = reader(values);
  const name = field("name");
  if (!name) errors.name = "Enter a name.";
  else if (name.length > MAX_NAME_LENGTH) {
    errors.name = `Use at most ${MAX_NAME_LENGTH} characters.`;
  }

  const email = field("email") ? parseEmail(field("email")) : null;
  if (field("email") && !email) errors.email = "Enter a valid email address.";
  const phone = field("phone") ? parsePhone(field("phone")) : null;
  if (field("phone") && !phone) errors.phone = PHONE_HINT;
  if (!field("email") && !field("phone")) {
    errors.email = "Enter an email address, a WhatsApp number, or both.";
  }
  return { name, email, phone };
}

export function parseInviteForm(values: FormValues): Parsed<NewInvite> {
  const errors: FormErrors = {};
  const value = parseContact(values, errors);
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, value };
}

export function parseClaimForm(values: FormValues): Parsed<ClaimInput> {
  const errors: FormErrors = {};
  const { name, email, phone } = parseContact(values, errors);
  const field = reader(values);

  const timeZone = field("timeZone");
  if (!isTimeZone(timeZone)) errors.timeZone = "Choose a time zone from the list.";

  const channels: ClaimChannel[] = [];
  if (email) {
    channels.push({ type: "EMAIL", address: email, consented: field("consent.EMAIL") === "on" });
  }
  if (phone) {
    channels.push({
      type: "WHATSAPP",
      address: phone,
      consented: field("consent.WHATSAPP") === "on",
    });
  }
  if (channels.length > 0 && !channels.some((channel) => channel.consented)) {
    errors.consent = "Agree to at least one way of receiving your plans.";
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { name, timeZone, channels } };
}
