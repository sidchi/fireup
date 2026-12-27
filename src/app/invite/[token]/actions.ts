"use server";

/**
 * Public on purpose: the person accepting has no account yet. The link token is the credential,
 * and every call checks it again.
 */
import type { ChannelType } from "@/generated/prisma/enums";
import { authSecret } from "@/lib/auth/options";
import { getPrisma } from "@/lib/db";
import { completeClaim, startClaim } from "@/lib/invite/claim";
import { createWhatsAppCodeSender } from "@/lib/invite/delivery";
import { parseClaimForm } from "@/lib/invite/forms";
import { createMailer } from "@/lib/mail/create";
import { formValues, type FormErrors, type FormValues } from "@/lib/trainer/profile-form";

export type ClaimState =
  | { step: "details"; values: FormValues; errors: FormErrors }
  | {
      step: "codes";
      values: FormValues;
      errors: FormErrors;
      claimId: string;
      channels: { type: ChannelType; address: string }[];
    }
  /** `signIn` is true if they gave an email address, which is what signing in takes. */
  | { step: "done"; signIn: boolean };

const START_ERRORS = {
  "invalid-link": "This invite link no longer works. Ask for a new one.",
  "rate-limited": "Too many codes have been requested. Wait a while, then try again.",
  "send-failed": "We could not send a code. Try another address, or try again later.",
  "wrong-address": "Use the email address or WhatsApp number your invite was sent to.",
} as const;

const FINISH_ERRORS = {
  "invalid-link": START_ERRORS["invalid-link"],
  stale: "These codes are out of date. Submit your details again.",
  "account-conflict":
    "These details cannot be joined to an account. If you already use fireup, enter the same email address and WhatsApp number you used before.",
} as const;

function secret(): string {
  const value = authSecret(process.env);
  if (!value) throw new Error("NEXTAUTH_SECRET is required");
  return value;
}

export async function acceptInvite(
  token: string,
  previous: ClaimState,
  data: FormData,
): Promise<ClaimState> {
  if (previous.step === "done") return previous;
  const submitted = formValues(data);

  if (previous.step === "codes") {
    // The claim id and channels come from the previous state, which the browser holds; the
    // server trusts neither and checks both against the database.
    const result = await completeClaim(
      getPrisma(),
      { secret: secret() },
      token,
      String(previous.claimId),
      {
        EMAIL: submitted["code.EMAIL"]?.trim(),
        WHATSAPP: submitted["code.WHATSAPP"]?.trim(),
      },
    );
    if (result.status === "accepted") {
      return { step: "done", signIn: previous.channels.some(({ type }) => type === "EMAIL") };
    }
    if (result.status === "wrong-code") {
      const errors: FormErrors = {};
      for (const [type, reason] of Object.entries(result.channels)) {
        errors[`code.${type}`] =
          reason === "wrong"
            ? "That code is not right."
            : "This code has expired. Start again for a new one.";
      }
      return { ...previous, errors };
    }
    return {
      step: "details",
      values: previous.values,
      errors: { form: FINISH_ERRORS[result.status] },
    };
  }

  const parsed = parseClaimForm(submitted);
  if (!parsed.ok) return { step: "details", values: submitted, errors: parsed.errors };

  const result = await startClaim(
    getPrisma(),
    {
      senders: {
        mailer: createMailer(process.env),
        whatsApp: createWhatsAppCodeSender(process.env),
      },
      secret: secret(),
    },
    token,
    parsed.value,
  );
  if (result.status !== "sent") {
    return { step: "details", values: submitted, errors: { form: START_ERRORS[result.status] } };
  }
  return {
    step: "codes",
    values: submitted,
    errors: {},
    claimId: result.claimId,
    channels: parsed.value.channels.map(({ type, address }) => ({ type, address })),
  };
}
