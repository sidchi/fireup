"use client";

import { useActionState } from "react";

import type { NoteFormState } from "@/app/client/actions";

import { useManualSubmit } from "./use-manual-submit";

const CONTROL = "mt-1 block w-full rounded-lg border border-neutral-300 px-3 py-2 text-base";

export function NoteForm({
  action,
  topics,
  nonce,
  maxLength,
}: {
  action: (state: NoteFormState, data: FormData) => Promise<NoteFormState>;
  /** Who the message goes to, and optionally which session it is about. */
  topics: { value: string; label: string }[];
  nonce: string;
  maxLength: number;
}) {
  const [state, formAction, pending] = useActionState(action, {
    accepted: 0,
    text: "",
    notice: null,
    error: null,
  });
  const onSubmit = useManualSubmit(formAction);

  return (
    <>
      {state.notice && (
        <p role="status" className="mt-2 text-sm">
          {state.notice}
        </p>
      )}
      <form
        // A new key empties the box once a message is accepted.
        key={state.accepted}
        aria-label="Message"
        action={formAction}
        onSubmit={onSubmit}
        className="mt-2 space-y-3"
      >
        {state.error && (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
            {state.error}
          </p>
        )}
        <input type="hidden" name="nonce" value={nonce} />
        <label className="block text-sm font-medium">
          To
          <select name="about" className={CONTROL}>
            {topics.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium">
          Your message
          <textarea
            name="text"
            rows={3}
            required
            maxLength={maxLength}
            defaultValue={state.text}
            className={CONTROL}
          />
        </label>
        <button
          type="submit"
          disabled={pending}
          className="bg-brand rounded-lg px-4 py-2 font-semibold text-white disabled:opacity-60"
        >
          {pending ? "Sending…" : "Send"}
        </button>
      </form>
    </>
  );
}
