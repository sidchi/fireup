"use server";

/**
 * Plan builder server actions. Each is a public endpoint, so each asks who is calling; ids from
 * the form only ever select among that trainer's own rows.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import type { LibraryFormState } from "@/app/trainer/library/actions";
import { getPrisma } from "@/lib/db";
import { createFileStore } from "@/lib/files/create";
import { parseTemplateItem } from "@/lib/library/forms";
import { deleteAttachment } from "@/lib/plan/attachments";
import { parsePlan, parseSession } from "@/lib/plan/forms";
import {
  addSessionItem,
  createPlan,
  createSession,
  deletePlan,
  deleteSession,
  moveSessionItem,
  removeSessionItem,
} from "@/lib/plan/plans";
import { formValues } from "@/lib/trainer/profile-form";
import { requireTrainerProfile } from "@/lib/trainer/require-profile";

const FAILURES = {
  limit: { form: "You have reached the limit. Delete something first." },
  "not-found": { form: "That entry no longer exists." },
};

const text = (data: FormData, name: string) => {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
};

async function requireTrainerId(): Promise<string> {
  return (await requireTrainerProfile("/trainer/clients")).id;
}

export async function submitPlan(
  previous: LibraryFormState,
  data: FormData,
): Promise<LibraryFormState> {
  const trainerId = await requireTrainerId();
  const values = formValues(data);
  const parsed = parsePlan(values);
  if (!parsed.ok) return { ...previous, values, errors: parsed.errors };

  const result = await createPlan(getPrisma(), trainerId, text(data, "id"), parsed.value);
  if (!result.ok) return { ...previous, values, errors: FAILURES[result.reason] };
  redirect(`/trainer/plans/${result.id}`);
}

export async function submitSession(
  previous: LibraryFormState,
  data: FormData,
): Promise<LibraryFormState> {
  const trainerId = await requireTrainerId();
  const values = formValues(data);
  const parsed = parseSession(values);
  if (!parsed.ok) return { ...previous, values, errors: parsed.errors };

  const result = await createSession(getPrisma(), trainerId, text(data, "id"), parsed.value);
  if (!result.ok) return { ...previous, values, errors: FAILURES[result.reason] };
  redirect(`/trainer/sessions/${result.id}`);
}

export async function submitSessionItem(
  previous: LibraryFormState,
  data: FormData,
): Promise<LibraryFormState> {
  const trainerId = await requireTrainerId();
  const values = formValues(data);
  const parsed = parseTemplateItem(values);
  if (!parsed.ok) return { ...previous, values, errors: parsed.errors };

  const result = await addSessionItem(getPrisma(), trainerId, text(data, "id"), parsed.value);
  if (result !== "added") return { ...previous, values, errors: FAILURES[result] };
  revalidatePath("/trainer/sessions/[id]", "page");
  return { values: {}, errors: {}, saved: previous.saved + 1 };
}

export async function changeSessionItem(data: FormData): Promise<void> {
  const trainerId = await requireTrainerId();
  const itemId = text(data, "itemId");
  const change = text(data, "change");
  if (!itemId) return;
  if (change === "up" || change === "down") {
    await moveSessionItem(getPrisma(), trainerId, itemId, change);
  } else if (change === "remove") {
    await removeSessionItem(getPrisma(), trainerId, itemId);
  }
  revalidatePath("/trainer/sessions/[id]", "page");
}

export async function removeAttachment(data: FormData): Promise<void> {
  const trainerId = await requireTrainerId();
  const store = createFileStore(process.env);
  const sessionId = await deleteAttachment(getPrisma(), store, trainerId, text(data, "id"));
  redirect(sessionId ? `/trainer/sessions/${sessionId}` : "/trainer/clients");
}

export async function removeSession(data: FormData): Promise<void> {
  const trainerId = await requireTrainerId();
  const store = createFileStore(process.env);
  const planId = await deleteSession(getPrisma(), store, trainerId, text(data, "id"));
  redirect(planId ? `/trainer/plans/${planId}` : "/trainer/clients");
}

export async function removePlan(data: FormData): Promise<void> {
  const trainerId = await requireTrainerId();
  const store = createFileStore(process.env);
  const clientId = await deletePlan(getPrisma(), store, trainerId, text(data, "id"));
  redirect(clientId ? `/trainer/clients/${clientId}` : "/trainer/clients");
}
