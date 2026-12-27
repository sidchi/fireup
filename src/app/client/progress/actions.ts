"use server";

/** Client measurement actions. Each is a public endpoint, so each asks who is calling. */
import { revalidatePath } from "next/cache";

import type { LibraryFormState } from "@/app/trainer/library/actions";
import { requireRole } from "@/lib/auth/server";
import { getPrisma } from "@/lib/db";
import { deleteMeasurement } from "@/lib/progress/measurements";
import { submitMeasurements } from "@/lib/progress/submit";

const PATH = "/client/progress";

async function actor() {
  const user = await requireRole(PATH, "CLIENT");
  return { role: "CLIENT", userId: user.id } as const;
}

export async function logMeasurements(
  previous: LibraryFormState,
  data: FormData,
): Promise<LibraryFormState> {
  const { values, errors, saved } = await submitMeasurements(getPrisma(), await actor(), data);
  if (saved) revalidatePath(PATH);
  return { values, errors, saved: previous.saved + (saved ? 1 : 0) };
}

export async function removeMeasurement(data: FormData): Promise<void> {
  const id = data.get("id");
  await deleteMeasurement(getPrisma(), await actor(), typeof id === "string" ? id : "");
  revalidatePath(PATH);
}
