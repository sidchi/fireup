"use client";

import { useActionState, useEffect, useRef } from "react";

import type { ClaimState } from "@/app/invite/[token]/actions";
import type { ChannelType } from "@/generated/prisma/enums";
import { CODE_LENGTH } from "@/lib/invite/code-length";
import type { FormValues } from "@/lib/trainer/profile-form";
import { modernTimeZone } from "@/lib/trainer/time-zone";

import { TextField } from "./text-field";
import { useManualSubmit } from "./use-manual-submit";

const CHANNELS = {
  EMAIL: { field: "email", label: "Email address", type: "email", autoComplete: "email" },
  WHATSAPP: {
    field: "phone",
    label: "WhatsApp number, with country code",
    type: "tel",
    autoComplete: "tel",
  },
} as const;
const CHANNEL_TYPES = Object.keys(CHANNELS) as ChannelType[];

const BUTTON = "bg-brand w-full rounded-lg px-4 py-2 font-semibold text-white disabled:opacity-60";

export function ClaimForm({
  action,
  initialValues,
  timeZones,
  consent,
}: {
  action: (state: ClaimState, data: FormData) => Promise<ClaimState>;
  initialValues: FormValues;
  timeZones: string[];
  consent: Record<ChannelType, string>;
}) {
  const [state, formAction, pending] = useActionState<ClaimState, FormData>(action, {
    step: "details",
    values: initialValues,
    errors: {},
  });
  const onSubmit = useManualSubmit(formAction);
  const zone = useRef<HTMLSelectElement>(null);
  const untouched = state.step === "details" && state.values === initialValues;

  useEffect(() => {
    if (!untouched || !zone.current) return;
    const browser = modernTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    if (timeZones.includes(browser)) zone.current.value = browser;
  }, [untouched, timeZones]);

  if (state.step === "done") {
    return (
      <div role="status" className="mt-6">
        <h2 className="text-xl font-semibold">You&apos;re in</h2>
        <p className="mt-2 text-neutral-700">
          Your plans will arrive the way you chose. You can close this page.
        </p>
        {state.signIn && (
          <p className="mt-3 text-neutral-700">
            To see them on the web and tick them off,{" "}
            <a href="/signin?callbackUrl=%2Fclient" className="underline">
              sign in with your email address
            </a>
            .
          </p>
        )}
      </div>
    );
  }

  const { errors, values } = state;
  const alert = errors.form && (
    <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
      {errors.form}
    </p>
  );

  if (state.step === "codes") {
    return (
      <form key="codes" action={formAction} onSubmit={onSubmit} className="mt-6 space-y-4">
        <p className="text-neutral-700">Enter the {CODE_LENGTH}-digit codes we sent you.</p>
        {state.channels.map(({ type, address }) => (
          <TextField
            key={type}
            label={`Code sent to ${address}`}
            name={`code.${type}`}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={CODE_LENGTH}
            error={errors[`code.${type}`]}
          />
        ))}
        <button type="submit" disabled={pending} className={BUTTON}>
          {pending ? "Checking…" : "Confirm"}
        </button>
        <p className="text-sm">
          {/* A reload, not a client transition: it goes back to the details step. */}
          <a href="" className="underline">
            Start again
          </a>
        </p>
      </form>
    );
  }

  return (
    <form
      key="details"
      action={formAction}
      onSubmit={onSubmit}
      noValidate
      className="mt-6 space-y-4"
    >
      {alert}
      <TextField
        label="Your name"
        name="name"
        autoComplete="name"
        defaultValue={values.name}
        error={errors.name}
      />
      <div>
        <label className="block text-sm font-medium">
          Time zone
          <select
            ref={zone}
            name="timeZone"
            defaultValue={values.timeZone}
            className="mt-1 block w-full rounded-lg border border-neutral-300 px-3 py-2 text-base"
          >
            {timeZones.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        {errors.timeZone && <span className="text-sm text-red-700">{errors.timeZone}</span>}
      </div>
      {CHANNEL_TYPES.map((type) => {
        const { field, label, ...input } = CHANNELS[type];
        return (
          <div key={type} className="space-y-2">
            <TextField
              {...input}
              label={label}
              name={field}
              defaultValue={values[field]}
              error={errors[field]}
            />
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                name={`consent.${type}`}
                defaultChecked={values[`consent.${type}`] === "on"}
                className="mt-1"
              />
              {consent[type]}
            </label>
          </div>
        );
      })}
      {errors.consent && (
        <p role="alert" className="text-sm text-red-700">
          {errors.consent}
        </p>
      )}
      <button type="submit" disabled={pending} className={BUTTON}>
        {pending ? "Sending…" : "Send me a code"}
      </button>
    </form>
  );
}
