"use server";

/** Scheduling server actions. Each asks who is calling before it touches anything. */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getPrisma } from "@/lib/db";
import { parseDateTime, parseSchedule } from "@/lib/schedule/forms";
import { toLocal } from "@/lib/schedule/local-time";
import {
  findSchedule,
  moveOccurrence,
  saveSchedule,
  setSkipped,
  stopSchedule,
} from "@/lib/schedule/schedules";
import { type FormErrors, formValues, type FormValues } from "@/lib/trainer/profile-form";
import { requireTrainerProfile } from "@/lib/trainer/require-profile";

export type ScheduleFormState = { values: FormValues | null; errors: FormErrors; saved: boolean };

const FAILURES = {
  "not-found": "That session no longer exists.",
  "no-dates": "That gives no dates in the future. Check the date and time.",
  "date-taken":
    "This session already has a date that day, past or skipped. Choose another, or restore it.",
};

const text = (data: FormData, name: string) => {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
};

async function requireTrainerId(): Promise<string> {
  return (await requireTrainerProfile("/trainer/clients")).id;
}

export async function submitSchedule(
  _previous: ScheduleFormState,
  data: FormData,
): Promise<ScheduleFormState> {
  const trainerId = await requireTrainerId();
  const values = formValues(data);
  const failed = (errors: FormErrors) => ({ values, errors, saved: false });
  const prisma = getPrisma();
  const sessionId = text(data, "id");
  const now = new Date();

  const current = await findSchedule(prisma, trainerId, sessionId, now);
  if (!current) return failed({ form: FAILURES["not-found"] });
  const parsed = parseSchedule(values, toLocal(now, current.clientTimeZone).date);
  if (!parsed.ok) return failed(parsed.errors);

  const result = await saveSchedule(prisma, trainerId, sessionId, parsed.value, now);
  if (result !== "saved") return failed({ form: FAILURES[result] });
  revalidatePath("/trainer/sessions/[id]", "page");
  return { values, errors: {}, saved: true };
}

export async function removeSchedule(data: FormData): Promise<void> {
  const trainerId = await requireTrainerId();
  await stopSchedule(getPrisma(), trainerId, text(data, "id"), new Date());
  revalidatePath("/trainer/sessions/[id]", "page");
}

/** Skip, restore or move one date. Works as a plain form post. */
export async function changeOccurrence(data: FormData): Promise<void> {
  const trainerId = await requireTrainerId();
  const id = text(data, "occurrenceId");
  const change = text(data, "change");
  const prisma = getPrisma();
  const now = new Date();

  let result;
  if (change === "skip" || change === "restore") {
    result = await setSkipped(prisma, trainerId, id, change === "skip", now);
  } else if (change === "move") {
    const to = parseDateTime(formValues(data));
    if (Object.keys(to.errors).length === 0) {
      result = await moveOccurrence(prisma, trainerId, id, to, now);
    }
  }
  const sessionId = result?.sessionId ?? text(data, "sessionId");
  const failed = result?.changed ? "" : "?change=failed";
  redirect(`/trainer/sessions/${encodeURIComponent(sessionId)}${failed}`);
}
