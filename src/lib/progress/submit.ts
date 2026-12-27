/** The measurement form's server side, shared by the client's and the trainer's actions. */
import type { PrismaClient } from "@/generated/prisma/client";
import { toLocal } from "@/lib/schedule/local-time";
import type { FormErrors, FormValues } from "@/lib/trainer/profile-form";

import { MEASUREMENT_FIELDS, parseMeasurements } from "./measurement-forms";
import { type Actor, ownProfile, saveMeasurements, type SaveResult } from "./measurements";

const FAILURES: Record<Exclude<SaveResult, "saved">, FormErrors> = {
  "not-found": { form: "That client is no longer available. Reload the page." },
  "client-recorded": {
    form: "Nothing was saved: the client has already entered one of these for that date.",
  },
};

export type SubmitResult = { values: FormValues; errors: FormErrors; saved: boolean };

export async function submitMeasurements(
  prisma: PrismaClient,
  actor: Actor,
  data: FormData,
  now: Date = new Date(),
): Promise<SubmitResult> {
  const text = (name: string) => {
    const value = data.get(name);
    return typeof value === "string" ? value : "";
  };
  const values: FormValues = Object.fromEntries(
    MEASUREMENT_FIELDS.map(({ name }) => [name, text(name)]),
  );
  const rejected = (errors: FormErrors): SubmitResult => ({ values, errors, saved: false });

  // The form posts the relationship as `id`; it only selects among the actor's own.
  const clientProfileId = text("id");
  const profile = await prisma.clientProfile.findUnique({
    where: { id: clientProfileId, ...ownProfile(actor) },
    select: { user: { select: { timeZone: true } } },
  });
  if (!profile) return rejected(FAILURES["not-found"]);

  const parsed = parseMeasurements(values, toLocal(now, profile.user.timeZone).date);
  if (!parsed.ok) return rejected(parsed.errors);
  const result = await saveMeasurements(prisma, actor, clientProfileId, parsed.value);
  if (result !== "saved") return rejected(FAILURES[result]);
  return { values: { date: values.date! }, errors: {}, saved: true };
}
