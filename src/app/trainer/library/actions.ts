"use server";

/**
 * Library server actions. Each is a public endpoint, so each asks who is calling; ids from the
 * form only ever select among that trainer's own rows.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getPrisma } from "@/lib/db";
import { deleteExercise, deleteFood, saveExercise, saveFood } from "@/lib/library/entries";
import { parseExercise, parseFood, parseTemplate, parseTemplateItem } from "@/lib/library/forms";
import {
  addTemplateItem,
  createTemplate,
  deleteTemplate,
  moveTemplateItem,
  removeTemplateItem,
  renameTemplate,
} from "@/lib/library/templates";
import { createVideoLookup } from "@/lib/library/video-lookup";
import { requireTrainerProfile } from "@/lib/trainer/require-profile";
import { formValues, type FormErrors, type FormValues } from "@/lib/trainer/profile-form";

export type LibraryFormState = {
  values: FormValues;
  errors: FormErrors;
  /** Counts successful saves, so the form knows when to clear itself. */
  saved: number;
};

const ROOT = "/trainer/library";

const FAILURES = {
  limit: { form: "Your library is full. Delete something first." },
  "not-found": { form: "That entry no longer exists." },
  "video-unavailable": {
    videoUrl: "YouTube says this video is private, removed or cannot be shared.",
  },
  "too-many-lookups": { videoUrl: "Too many video links in the last hour. Try again later." },
} satisfies Record<string, FormErrors>;

const text = (data: FormData, name: string) => {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
};

async function requireTrainerId(): Promise<string> {
  return (await requireTrainerProfile(ROOT)).id;
}

function done(previous: LibraryFormState): LibraryFormState {
  revalidatePath(ROOT, "layout");
  return { values: {}, errors: {}, saved: previous.saved + 1 };
}

export async function submitExercise(
  previous: LibraryFormState,
  data: FormData,
): Promise<LibraryFormState> {
  const trainerId = await requireTrainerId();
  const values = formValues(data);
  const parsed = parseExercise(values);
  if (!parsed.ok) return { ...previous, values, errors: parsed.errors };

  const id = text(data, "id") || undefined;
  const lookup = createVideoLookup(process.env);
  const result = await saveExercise(getPrisma(), lookup, trainerId, parsed.value, id);
  if (!result.ok) return { ...previous, values, errors: FAILURES[result.reason] };
  if (id) redirect(`${ROOT}/exercises`);
  return done(previous);
}

export async function submitFood(
  previous: LibraryFormState,
  data: FormData,
): Promise<LibraryFormState> {
  const trainerId = await requireTrainerId();
  const values = formValues(data);
  const parsed = parseFood(values);
  if (!parsed.ok) return { ...previous, values, errors: parsed.errors };

  const id = text(data, "id") || undefined;
  const result = await saveFood(getPrisma(), trainerId, parsed.value, id);
  if (!result.ok) return { ...previous, values, errors: FAILURES[result.reason] };
  if (id) redirect(`${ROOT}/foods`);
  return done(previous);
}

export async function removeExercise(data: FormData): Promise<void> {
  const trainerId = await requireTrainerId();
  const id = text(data, "id");
  const result = await deleteExercise(getPrisma(), trainerId, id);
  revalidatePath(ROOT, "layout");
  redirect(
    result === "in-use"
      ? `${ROOT}/exercises/${encodeURIComponent(id)}?in-use`
      : `${ROOT}/exercises`,
  );
}

export async function removeFood(data: FormData): Promise<void> {
  const trainerId = await requireTrainerId();
  const id = text(data, "id");
  const result = await deleteFood(getPrisma(), trainerId, id);
  revalidatePath(ROOT, "layout");
  redirect(
    result === "in-use" ? `${ROOT}/foods/${encodeURIComponent(id)}?in-use` : `${ROOT}/foods`,
  );
}

export async function submitTemplate(
  previous: LibraryFormState,
  data: FormData,
): Promise<LibraryFormState> {
  const trainerId = await requireTrainerId();
  const values = formValues(data);
  const parsed = parseTemplate(values);
  if (!parsed.ok) return { ...previous, values, errors: parsed.errors };

  const id = text(data, "id");
  if (id) {
    if (!(await renameTemplate(getPrisma(), trainerId, id, parsed.value.name))) {
      return { ...previous, values, errors: FAILURES["not-found"] };
    }
    revalidatePath(ROOT, "layout");
    return { values, errors: {}, saved: previous.saved };
  }
  const created = await createTemplate(getPrisma(), trainerId, parsed.value.name);
  if (!created) return { ...previous, values, errors: FAILURES.limit };
  redirect(`${ROOT}/templates/${created}`);
}

export async function submitTemplateItem(
  previous: LibraryFormState,
  data: FormData,
): Promise<LibraryFormState> {
  const trainerId = await requireTrainerId();
  const values = formValues(data);
  const parsed = parseTemplateItem(values);
  if (!parsed.ok) return { ...previous, values, errors: parsed.errors };

  const result = await addTemplateItem(getPrisma(), trainerId, text(data, "id"), parsed.value);
  if (result === "limit") {
    return { ...previous, values, errors: { form: "This template is full." } };
  }
  if (result === "not-found") return { ...previous, values, errors: FAILURES["not-found"] };
  return done(previous);
}

export async function changeTemplateItem(data: FormData): Promise<void> {
  const trainerId = await requireTrainerId();
  const itemId = text(data, "itemId");
  const change = text(data, "change");
  if (!itemId) return;
  if (change === "up" || change === "down") {
    await moveTemplateItem(getPrisma(), trainerId, itemId, change);
  } else if (change === "remove") {
    await removeTemplateItem(getPrisma(), trainerId, itemId);
  }
  revalidatePath(ROOT, "layout");
}

export async function removeTemplate(data: FormData): Promise<void> {
  const trainerId = await requireTrainerId();
  await deleteTemplate(getPrisma(), trainerId, text(data, "id"));
  revalidatePath(ROOT, "layout");
  redirect(`${ROOT}/templates`);
}
