import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DeleteButton } from "@/components/delete-button";
import { LibraryForm } from "@/components/library-form";
import { LibraryShell } from "@/components/library-shell";
import { getPrisma } from "@/lib/db";
import { describeExercise, describeFood } from "@/lib/library/describe";
import { listExercises, listFoods } from "@/lib/library/entries";
import { NOTE_FIELDS, TEMPLATE_FIELDS, type FieldSpec } from "@/lib/library/forms";
import { findTemplate } from "@/lib/library/templates";
import { requireTrainerProfile } from "@/lib/trainer/require-profile";

import {
  changeTemplateItem,
  removeTemplate,
  submitTemplate,
  submitTemplateItem,
} from "../../actions";

export const metadata: Metadata = { title: "Edit template" };

export default async function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const profile = await requireTrainerProfile("/trainer/library/templates");
  const prisma = getPrisma();
  const template = await findTemplate(prisma, profile.id, id);
  if (!template) notFound();
  const [exercises, foods] = await Promise.all([
    listExercises(prisma, profile.id),
    listFoods(prisma, profile.id),
  ]);

  const entryFields: FieldSpec[] = [
    {
      name: "entry",
      label: "Exercise or food item",
      kind: "select",
      options: [
        ...exercises.map(({ id, name }) => ({ value: `EXERCISE:${id}`, label: name })),
        ...foods.map(({ id, name }) => ({ value: `FOOD:${id}`, label: `${name} (food)` })),
      ],
    },
    { name: "details", label: "Extra instruction (optional)", kind: "text", maxLength: 200 },
  ];

  return (
    <LibraryShell title={template.name} userName={profile.user.name}>
      <ol aria-label="Template items" className="mt-6 divide-y divide-neutral-200">
        {template.items.map((item, index) => {
          const title = item.exercise?.name ?? item.food?.name ?? item.note;
          const summary = item.exercise
            ? describeExercise(item.exercise)
            : item.food && describeFood(item.food);
          return (
            <li key={item.id} className="flex items-center justify-between gap-4 py-3">
              <div className="min-w-0">
                <p className="font-medium break-words">{title}</p>
                <p className="text-sm text-neutral-600">
                  {[summary, item.details].filter(Boolean).join(" · ")}
                </p>
              </div>
              <form action={changeTemplateItem} className="flex gap-3 text-sm">
                <input type="hidden" name="itemId" value={item.id} />
                {(
                  [
                    ["up", "Up", index === 0],
                    ["down", "Down", index === template.items.length - 1],
                    ["remove", "Remove", false],
                  ] as const
                ).map(([change, label, disabled]) => (
                  <button
                    key={change}
                    type="submit"
                    name="change"
                    value={change}
                    disabled={disabled}
                    className="underline disabled:opacity-40"
                  >
                    {label}
                    <span className="sr-only"> {title}</span>
                  </button>
                ))}
              </form>
            </li>
          );
        })}
      </ol>
      {template.items.length === 0 && <p className="text-sm">Nothing in this template yet.</p>}

      <h2 className="mt-8 font-semibold">Add from your library</h2>
      <LibraryForm
        action={submitTemplateItem}
        fields={entryFields}
        label="Add from your library"
        submitLabel="Add item"
        id={template.id}
      />

      <h2 className="mt-8 font-semibold">Add a note</h2>
      <LibraryForm
        action={submitTemplateItem}
        fields={NOTE_FIELDS}
        label="Add a note"
        submitLabel="Add note"
        id={template.id}
      />

      <h2 className="mt-8 font-semibold">Rename</h2>
      <LibraryForm
        action={submitTemplate}
        fields={TEMPLATE_FIELDS}
        label="Rename template"
        submitLabel="Save name"
        id={template.id}
        initialValues={{ name: template.name }}
      />
      <DeleteButton action={removeTemplate} id={template.id} label="Delete template" />
    </LibraryShell>
  );
}
