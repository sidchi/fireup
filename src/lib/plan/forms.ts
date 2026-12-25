import { type FieldSpec, type Parsed, parseFields } from "@/lib/library/forms";
import type { FormValues } from "@/lib/trainer/profile-form";

const title: FieldSpec = {
  name: "title",
  label: "Title",
  kind: "text",
  required: true,
  maxLength: 80,
};

export const PLAN_FIELDS: FieldSpec[] = [
  { ...title, label: "Plan title" },
  { name: "notes", label: "Notes (optional)", kind: "multiline", maxLength: 1000 },
];

/** The session form, offering the trainer's templates as a starting point. */
export function sessionFields(templates: { id: string; name: string }[]): FieldSpec[] {
  return [
    { ...title, label: "Session title" },
    {
      name: "templateId",
      label: "Start from a template (optional)",
      kind: "select",
      options: templates.map(({ id, name }) => ({ value: id, label: name })),
    },
  ];
}

export function parsePlan(values: FormValues): Parsed<{ title: string; notes: string | null }> {
  return parseFields(PLAN_FIELDS, values) as Parsed<{ title: string; notes: string | null }>;
}

export function parseSession(
  values: FormValues,
): Parsed<{ title: string; templateId: string | null }> {
  return parseFields(sessionFields([]), values) as Parsed<{
    title: string;
    templateId: string | null;
  }>;
}
