/** What can be measured, and the server-side validation of the form that logs it. */
import type { MeasurementMetric } from "@/generated/prisma/enums";
import { type FieldSpec, parseFields } from "@/lib/library/forms";
import { addDays, isLocalDate } from "@/lib/schedule/local-time";
import type { FormErrors, FormValues } from "@/lib/trainer/profile-form";

/** How far back a measurement may be dated. */
export const BACKDATE_DAYS = 365;

/** In the order they are shown. The ranges only catch slips of the finger and wrong units. */
export const METRICS: {
  metric: MeasurementMetric;
  field: string;
  label: string;
  unit: string;
  min: number;
  max: number;
}[] = [
  { metric: "WEIGHT", field: "weight", label: "Weight", unit: "kg", min: 20, max: 400 },
  { metric: "WAIST", field: "waist", label: "Waist", unit: "cm", min: 30, max: 250 },
  { metric: "HIPS", field: "hips", label: "Hips", unit: "cm", min: 30, max: 250 },
  { metric: "CHEST", field: "chest", label: "Chest", unit: "cm", min: 30, max: 250 },
  { metric: "BODY_FAT", field: "bodyFat", label: "Body fat", unit: "%", min: 2, max: 75 },
];

export const MEASUREMENT_FIELDS: FieldSpec[] = [
  { name: "date", label: "Date", kind: "date", required: true, maxLength: 10 },
  ...METRICS.map(({ field, label, unit, min, max }): FieldSpec => ({
    name: field,
    label: `${label} in ${unit} (optional)`,
    kind: "number",
    min,
    max,
  })),
];

export type MeasurementInput = {
  date: string;
  values: { metric: MeasurementMetric; valueTenths: number }[];
};

export type ParsedMeasurements =
  { ok: true; value: MeasurementInput } | { ok: false; errors: FormErrors };

/** `today` is where the client is: their day is the one a measurement belongs to. */
export function parseMeasurements(values: FormValues, today: string): ParsedMeasurements {
  const parsed = parseFields(MEASUREMENT_FIELDS, values);
  if (!parsed.ok) return parsed;
  const date = parsed.value.date as string;
  if (!isLocalDate(date) || date > today || date < addDays(today, -BACKDATE_DAYS)) {
    return { ok: false, errors: { date: "Choose a date in the last year, up to today." } };
  }
  const filled = METRICS.flatMap(({ metric, field }) => {
    const value = parsed.value[field];
    return typeof value === "number" ? [{ metric, valueTenths: Math.round(value * 10) }] : [];
  });
  if (filled.length === 0) {
    return { ok: false, errors: { form: "Enter at least one measurement." } };
  }
  return { ok: true, value: { date, values: filled } };
}
