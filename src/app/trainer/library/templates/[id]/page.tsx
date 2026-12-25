import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DeleteButton } from "@/components/delete-button";
import { LibraryForm } from "@/components/library-form";
import { LibraryShell } from "@/components/library-shell";
import { OrderedItems } from "@/components/ordered-items";
import { getPrisma } from "@/lib/db";
import { describeExercise, describeFood } from "@/lib/library/describe";
import { listExercises, listFoods } from "@/lib/library/entries";
import { entryFields } from "@/lib/library/entry-fields";
import { NOTE_FIELDS, TEMPLATE_FIELDS } from "@/lib/library/forms";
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

  return (
    <LibraryShell title={template.name} userName={profile.user.name}>
      <OrderedItems
        label="Template items"
        action={changeTemplateItem}
        items={template.items.map((item) => {
          const summary = item.exercise
            ? describeExercise(item.exercise)
            : item.food && describeFood(item.food);
          return {
            id: item.id,
            title: item.exercise?.name ?? item.food?.name ?? item.note!,
            summary: [summary, item.details].filter(Boolean).join(" · "),
          };
        })}
      />
      {template.items.length === 0 && <p className="text-sm">Nothing in this template yet.</p>}

      <h2 className="mt-8 font-semibold">Add from your library</h2>
      <LibraryForm
        action={submitTemplateItem}
        fields={entryFields(exercises, foods)}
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
