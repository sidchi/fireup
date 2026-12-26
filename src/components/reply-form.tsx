"use client";

import { useActionState } from "react";

import type { ReplyFormState } from "@/app/trainer/inbox/actions";

import { useManualSubmit } from "./use-manual-submit";

const CONTROL = "mt-1 block w-full rounded-lg border border-neutral-300 px-3 py-2 text-base";

export function ReplyForm({
  action,
  clientProfileId,
  channels,
  nonce,
  maxLength,
}: {
  action: (state: ReplyFormState, data: FormData) => Promise<ReplyFormState>;
  clientProfileId: string;
  /** Those that can be written to now; the first is preselected. */
  channels: { value: string; label: string }[];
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
        <p role="status" className="mt-4 text-sm">
          {state.notice}
        </p>
      )}
      {channels.length > 0 && (
        <form
          // A new key empties the box once a message is accepted.
          key={state.accepted}
          aria-label="Reply"
          action={formAction}
          onSubmit={onSubmit}
          className="mt-4 space-y-3"
        >
          {state.error && (
            <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
              {state.error}
            </p>
          )}
          <input type="hidden" name="clientProfileId" value={clientProfileId} />
          <input type="hidden" name="nonce" value={nonce} />
          <label className="block text-sm font-medium">
            Send by
            <select name="channel" className={CONTROL}>
              {channels.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-medium">
            Message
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
      )}
    </>
  );
}
