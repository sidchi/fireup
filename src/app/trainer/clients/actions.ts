"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireRole } from "@/lib/auth/server";
import { getPrisma } from "@/lib/db";
import { inviteEmail, inviteText, whatsAppShareUrl } from "@/lib/invite/delivery";
import { parseInviteForm } from "@/lib/invite/forms";
import { createInvite, revokeInvite } from "@/lib/invite/invites";
import { createMailer } from "@/lib/mail/create";
import { appOrigin } from "@/lib/origin";
import { findTrainerProfile } from "@/lib/trainer/profile";
import { formValues, type FormErrors, type FormValues } from "@/lib/trainer/profile-form";

export type InviteFormState = {
  values: FormValues;
  errors: FormErrors;
  /** Set once, right after creating: the link cannot be shown again. */
  created?: {
    name: string;
    link: string;
    /** Null when no email was asked for. */
    emailed: boolean | null;
    whatsAppUrl: string | null;
  };
};

async function requireTrainer() {
  const user = await requireRole("/trainer/clients", "TRAINER");
  const profile = await findTrainerProfile(getPrisma(), user.id);
  if (!profile) redirect("/trainer/onboarding");
  return profile;
}

export async function inviteClient(
  _previous: InviteFormState,
  data: FormData,
): Promise<InviteFormState> {
  const profile = await requireTrainer();
  const values = formValues(data);
  const parsed = parseInviteForm(values);
  if (!parsed.ok) return { values, errors: parsed.errors };

  const invite = await createInvite(getPrisma(), profile.id, parsed.value);
  if (!invite) {
    return { values, errors: { form: "You have reached today's invite limit. Try tomorrow." } };
  }
  const { name, email, phone } = parsed.value;
  const link = `${appOrigin(process.env)}/invite/${invite.token}`;

  let emailed: boolean | null = null;
  if (email) {
    try {
      await createMailer(process.env).send(inviteEmail(email, profile.businessName, link));
      emailed = true;
    } catch (error) {
      // The invite stands: the trainer still has the link.
      console.error(`[invite] invite email failed (${(error as Error).name})`);
      emailed = false;
    }
  }

  revalidatePath("/trainer/clients");
  const whatsAppUrl = phone
    ? whatsAppShareUrl(phone, inviteText(profile.businessName, link))
    : null;
  return { values: {}, errors: {}, created: { name, link, emailed, whatsAppUrl } };
}

export async function revokeClientInvite(data: FormData): Promise<void> {
  const profile = await requireTrainer();
  const inviteId = data.get("inviteId");
  if (typeof inviteId !== "string") return;
  await revokeInvite(getPrisma(), profile.id, inviteId);
  revalidatePath("/trainer/clients");
}
