import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DeleteButton } from "@/components/delete-button";
import { LibraryForm } from "@/components/library-form";
import { LibraryShell } from "@/components/library-shell";
import { getPrisma } from "@/lib/db";
import { findFood } from "@/lib/library/entries";
import { FOOD_FIELDS } from "@/lib/library/forms";
import { requireTrainerProfile } from "@/lib/trainer/require-profile";

import { removeFood, submitFood } from "../../actions";

export const metadata: Metadata = { title: "Edit food item" };

export default async function FoodPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const profile = await requireTrainerProfile("/trainer/library/foods");
  const food = await findFood(getPrisma(), profile.id, id);
  if (!food) notFound();
  const inUse = "in-use" in (await searchParams);

  return (
    <LibraryShell title={food.name} userName={profile.user.name}>
      {inUse && (
        <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">
          A template uses this food item. Remove it from your templates before deleting it.
        </p>
      )}
      <LibraryForm
        action={submitFood}
        fields={FOOD_FIELDS}
        label="Edit food item"
        submitLabel="Save"
        id={food.id}
        initialValues={{
          name: food.name,
          serving: food.serving,
          calories: food.calories?.toString() ?? "",
          proteinG: food.proteinG?.toString() ?? "",
          carbsG: food.carbsG?.toString() ?? "",
          fatG: food.fatG?.toString() ?? "",
          notes: food.notes ?? "",
        }}
      />
      <DeleteButton action={removeFood} id={food.id} label="Delete food item" />
    </LibraryShell>
  );
}
