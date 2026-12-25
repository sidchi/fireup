import { DETAILS_MAX_LENGTH, type FieldSpec } from "./forms";

/** The "add from your library" form; `parseTemplateItem` reads what it sends. */
export function entryFields(
  exercises: { id: string; name: string }[],
  foods: { id: string; name: string }[],
): FieldSpec[] {
  return [
    {
      name: "entry",
      label: "Exercise or food item",
      kind: "select",
      options: [
        ...exercises.map(({ id, name }) => ({ value: `EXERCISE:${id}`, label: name })),
        ...foods.map(({ id, name }) => ({ value: `FOOD:${id}`, label: `${name} (food)` })),
      ],
    },
    {
      name: "details",
      label: "Extra instruction (optional)",
      kind: "text",
      maxLength: DETAILS_MAX_LENGTH,
    },
  ];
}
