/**
 * The trainer profile form: its field names, and the validation that runs on the server. Browser
 * checks are a convenience; this is the one that counts.
 */
import type { Specialty } from "@/generated/prisma/enums";

import { contrastWithWhite, isHexColor, MIN_CONTRAST } from "./brand";
import { parseDay, WEEKDAYS, type Interval } from "./business-hours";
import { isTimeZone } from "./time-zone";

export const MAX_NAME_LENGTH = 80;
export const MAX_TAGLINE_LENGTH = 120;

export const SPECIALTY_LABELS: Record<Specialty, string> = {
  TRAINER: "Fitness trainer",
  DIETITIAN: "Dietitian",
};

export type TrainerProfileInput = {
  name: string;
  businessName: string;
  specialty: Specialty;
  timeZone: string;
  tagline: string | null;
  brandColor: string;
  hours: Interval[];
};

/** What was typed, keyed by field name, so a rejected form can be shown again unchanged. */
export type FormValues = Record<string, string>;

/** Error messages keyed by field name, or `hours.<weekday>` for a day's hours. */
export type FormErrors = Record<string, string>;

export type ParsedProfile =
  { ok: true; profile: TrainerProfileInput } | { ok: false; errors: FormErrors };

export function formValues(data: FormData): FormValues {
  const values: FormValues = {};
  for (const [key, value] of data) {
    if (typeof value === "string") values[key] = value;
  }
  return values;
}

export function parseProfile(values: FormValues): ParsedProfile {
  const errors: FormErrors = {};
  const field = (name: string) => (Object.hasOwn(values, name) ? values[name]!.trim() : "");

  const required = (name: "name" | "businessName", label: string) => {
    const value = field(name);
    if (!value) errors[name] = `Enter ${label}.`;
    else if (value.length > MAX_NAME_LENGTH) {
      errors[name] = `Use at most ${MAX_NAME_LENGTH} characters.`;
    }
    return value;
  };
  const name = required("name", "your name");
  const businessName = required("businessName", "a business name");

  const specialty = field("specialty");
  if (!Object.hasOwn(SPECIALTY_LABELS, specialty)) errors.specialty = "Choose what you do.";

  const timeZone = field("timeZone");
  if (!isTimeZone(timeZone)) errors.timeZone = "Choose a time zone from the list.";

  const tagline = field("tagline");
  if (tagline.length > MAX_TAGLINE_LENGTH) {
    errors.tagline = `Use at most ${MAX_TAGLINE_LENGTH} characters.`;
  }

  const brandColor = field("brandColor").toLowerCase();
  if (!isHexColor(brandColor)) errors.brandColor = "Choose a colour.";
  else if (contrastWithWhite(brandColor) < MIN_CONTRAST) {
    errors.brandColor = "Too light to read white text on. Choose a darker colour.";
  }

  const hours: Interval[] = [];
  WEEKDAYS.forEach((_, index) => {
    const day = parseDay(index + 1, field);
    if ("error" in day) errors[`hours.${index + 1}`] = day.error;
    else hours.push(...day.intervals);
  });

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    profile: {
      name,
      businessName,
      specialty: specialty as Specialty,
      timeZone,
      tagline: tagline || null,
      brandColor,
      hours,
    },
  };
}
