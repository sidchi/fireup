"use client";

import { useActionState, useEffect, useRef } from "react";

import type { InviteFormState } from "@/app/trainer/clients/actions";

import { TextField } from "./text-field";
import { useManualSubmit } from "./use-manual-submit";

export function InviteForm({
  action,
}: {
  action: (state: InviteFormState, data: FormData) => Promise<InviteFormState>;
}) {
  const [{ values, errors, created }, formAction, pending] = useActionState(action, {
    values: {},
    errors: {},
  });
  const onSubmit = useManualSubmit(formAction);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (created) form.current?.reset();
  }, [created]);

  return (
    <>
      {created && (
        <div role="status" className="mt-3 rounded-lg bg-green-50 p-3 text-sm text-green-900">
          <p className="font-medium">Invite for {created.name} is ready.</p>
          {created.emailed === true && <p>We emailed it to them.</p>}
          {created.emailed === false && <p>The email could not be sent. Share the link below.</p>}
          {created.whatsAppUrl && (
            <p>
              <a href={created.whatsAppUrl} target="_blank" rel="noreferrer" className="underline">
                Send it from your WhatsApp
              </a>
            </p>
          )}
          <label className="mt-2 block">
            Invite link (shown only now)
            <input
              readOnly
              value={created.link}
              onFocus={(event) => event.target.select()}
              className="mt-1 block w-full rounded border border-green-300 bg-white px-2 py-1"
            />
          </label>
        </div>
      )}
      <form
        ref={form}
        action={formAction}
        onSubmit={onSubmit}
        noValidate
        className="mt-3 space-y-3"
      >
        {errors.form && (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
            {errors.form}
          </p>
        )}
        <TextField
          label="Client's name"
          name="name"
          autoComplete="off"
          defaultValue={values.name}
          error={errors.name}
        />
        <TextField
          label="Email address"
          name="email"
          type="email"
          autoComplete="off"
          defaultValue={values.email}
          error={errors.email}
        />
        <TextField
          label="WhatsApp number, with country code"
          name="phone"
          type="tel"
          autoComplete="off"
          defaultValue={values.phone}
          error={errors.phone}
        />
        <button
          type="submit"
          disabled={pending}
          className="bg-brand w-full rounded-lg px-4 py-2 font-semibold text-white disabled:opacity-60"
        >
          {pending ? "Creating…" : "Create invite"}
        </button>
      </form>
    </>
  );
}
