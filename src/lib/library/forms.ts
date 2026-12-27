/**
 * The library forms: what each one asks for, and the validation that runs on the server. The
 * field lists drive both the rendered inputs and their limits, so the two cannot drift.
 */
import type { FormErrors, FormValues } from "@/lib/trainer/profile-form";

import { parseYouTubeUrl } from "./youtube";

export type FieldSpec = {
  name: string;
  label: string;
  kind: "text" | "multiline" | "number" | "url" | "select" | "date";
  /** For "select". */
  options?: { value: string; label: string }[];
  required?: boolean;
  maxLength?: number;
  min?: number;
  max?: number;
  /** Whole numbers only. */
  integer?: boolean;
};

const name: FieldSpec = {
  name: "name",
  label: "Name",
  kind: "text",
  required: true,
  maxLength: 80,
};
const notes: FieldSpec = {
  name: "notes",
  label: "Notes (optional)",
  kind: "multiline",
  maxLength: 1000,
};
const macro = (field: string, label: string): FieldSpec => ({
  name: field,
  label: `${label} in grams (optional)`,
  kind: "number",
  min: 0,
  max: 1000,
});

export const EXERCISE_FIELDS: FieldSpec[] = [
  name,
  { name: "sets", label: "Sets (optional)", kind: "number", integer: true, min: 1, max: 100 },
  { name: "reps", label: "Reps or duration (optional)", kind: "text", maxLength: 40 },
  { name: "videoUrl", label: "YouTube link (optional)", kind: "url", maxLength: 200 },
  notes,
];

export const FOOD_FIELDS: FieldSpec[] = [
  name,
  { name: "serving", label: "Serving size", kind: "text", required: true, maxLength: 80 },
  { name: "calories", label: "Calories (optional)", kind: "number", integer: true, max: 10000 },
  macro("proteinG", "Protein"),
  macro("carbsG", "Carbs"),
  macro("fatG", "Fat"),
  notes,
];

export const TEMPLATE_FIELDS: FieldSpec[] = [{ ...name, label: "Template name" }];

export const NOTE_FIELDS: FieldSpec[] = [
  { name: "note", label: "Note", kind: "text", required: true, maxLength: 200 },
];

export const DETAILS_MAX_LENGTH = 200;

export type Parsed<T> = { ok: true; value: T } | { ok: false; errors: FormErrors };

type Cleaned = Record<string, string | number | null>;

/** Trims, turns blank optional fields into null and checks each field against its spec. */
export function parseFields(specs: FieldSpec[], values: FormValues): Parsed<Cleaned> {
  const errors: FormErrors = {};
  const value: Cleaned = {};
  for (const spec of specs) {
    const text = (Object.hasOwn(values, spec.name) ? values[spec.name]! : "").trim();
    value[spec.name] = null;
    if (!text) {
      if (spec.required) errors[spec.name] = "This is required.";
    } else if (spec.kind === "number") {
      const number = Number(text);
      const min = spec.min ?? 0;
      const max = spec.max!;
      // Number() also accepts "0x1f" and "1e3"; only plain decimals are meant.
      if (!/^\d+(\.\d+)?$/.test(text) || number < min || number > max) {
        errors[spec.name] = `Enter a number from ${min} to ${max}.`;
      } else if (spec.integer && !Number.isInteger(number)) {
        errors[spec.name] = "Enter a whole number.";
      } else value[spec.name] = number;
    } else if (text.length > spec.maxLength!) {
      errors[spec.name] = `Use at most ${spec.maxLength} characters.`;
    } else value[spec.name] = text;
  }
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, value };
}

export type ExerciseInput = {
  name: string;
  sets: number | null;
  reps: string | null;
  notes: string | null;
  videoId: string | null;
};

export function parseExercise(values: FormValues): Parsed<ExerciseInput> {
  const parsed = parseFields(EXERCISE_FIELDS, values);
  const errors: FormErrors = parsed.ok ? {} : parsed.errors;
  const link = (Object.hasOwn(values, "videoUrl") ? values.videoUrl! : "").trim();
  const videoId = link ? parseYouTubeUrl(link) : null;
  if (link && !videoId) errors.videoUrl ??= "Paste a link to a YouTube video.";
  if (!parsed.ok || errors.videoUrl) return { ok: false, errors };
  const { name, sets, reps, notes } = parsed.value;
  return { ok: true, value: { name, sets, reps, notes, videoId } as ExerciseInput };
}

export type FoodInput = {
  name: string;
  serving: string;
  calories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  notes: string | null;
};

export function parseFood(values: FormValues): Parsed<FoodInput> {
  return parseFields(FOOD_FIELDS, values) as Parsed<FoodInput>;
}

export function parseTemplate(values: FormValues): Parsed<{ name: string }> {
  return parseFields(TEMPLATE_FIELDS, values) as Parsed<{ name: string }>;
}

export type TemplateItemInput =
  | { kind: "EXERCISE"; exerciseId: string; details: string | null }
  | { kind: "FOOD"; foodId: string; details: string | null }
  | { kind: "NOTE"; note: string };

/** The add-item forms send `note`, or `entry` ("EXERCISE:<id>" or "FOOD:<id>") and `details`. */
export function parseTemplateItem(values: FormValues): Parsed<TemplateItemInput> {
  if (Object.hasOwn(values, "note")) {
    const parsed = parseFields(NOTE_FIELDS, values);
    if (!parsed.ok) return parsed;
    return { ok: true, value: { kind: "NOTE", note: parsed.value.note as string } };
  }
  const [kind, id] = (values.entry ?? "").split(":");
  if (!id || (kind !== "EXERCISE" && kind !== "FOOD")) {
    return { ok: false, errors: { entry: "Choose something from your library." } };
  }
  const details = (values.details ?? "").trim() || null;
  if (details && details.length > DETAILS_MAX_LENGTH) {
    return { ok: false, errors: { details: `Use at most ${DETAILS_MAX_LENGTH} characters.` } };
  }
  return {
    ok: true,
    value:
      kind === "EXERCISE"
        ? { kind, exerciseId: id, details }
        : { kind: "FOOD", foodId: id, details },
  };
}
