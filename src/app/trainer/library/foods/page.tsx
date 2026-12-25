import type { Metadata } from "next";
import Link from "next/link";

import { LibraryForm } from "@/components/library-form";
import { LibraryShell } from "@/components/library-shell";
import { getPrisma } from "@/lib/db";
import { describeFood } from "@/lib/library/describe";
import { listFoods } from "@/lib/library/entries";
import { FOOD_FIELDS } from "@/lib/library/forms";
import { requireTrainerProfile } from "@/lib/trainer/require-profile";

import { submitFood } from "../actions";

export const metadata: Metadata = { title: "Food items" };

export default async function FoodsPage() {
  const profile = await requireTrainerProfile("/trainer/library/foods");
  const foods = await listFoods(getPrisma(), profile.id);

  return (
    <LibraryShell title="Food items" userName={profile.user.name}>
      <ul aria-label="Your food items" className="mt-6 divide-y divide-neutral-200">
        {foods.map((food) => (
          <li key={food.id} className="py-3">
            <Link href={`/trainer/library/foods/${food.id}`} className="font-medium underline">
              {food.name}
            </Link>
            <p className="text-sm text-neutral-600">{describeFood(food)}</p>
          </li>
        ))}
      </ul>
      {foods.length === 0 && <p className="text-sm">No food items yet.</p>}

      <h2 className="mt-8 font-semibold">Add a food item</h2>
      <LibraryForm
        action={submitFood}
        fields={FOOD_FIELDS}
        label="Add a food item"
        submitLabel="Add food item"
      />
    </LibraryShell>
  );
}
