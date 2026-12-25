"use server";

import { redirect } from "next/navigation";

import { requireRole } from "@/lib/auth/server";
import { getPrisma } from "@/lib/db";
import { saveTrainerProfile } from "@/lib/trainer/profile";
import {
  formValues,
  parseProfile,
  type FormErrors,
  type FormValues,
} from "@/lib/trainer/profile-form";

export type ProfileFormState = { values: FormValues; errors: FormErrors };

/**
 * A server action is a public endpoint, so it checks the role itself (Next.js checks the
 * request's Origin). The row written is the session user's, whatever the form contains.
 */
export async function saveProfile(
  _previous: ProfileFormState,
  data: FormData,
): Promise<ProfileFormState> {
  const user = await requireRole("/trainer", "TRAINER");
  const values = formValues(data);
  const parsed = parseProfile(values);
  if (!parsed.ok) return { values, errors: parsed.errors };

  await saveTrainerProfile(getPrisma(), user.id, parsed.profile);
  redirect("/trainer");
}
