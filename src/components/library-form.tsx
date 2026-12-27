"use client";

import { useActionState, useId } from "react";

import type { LibraryFormState } from "@/app/trainer/library/actions";
import type { FieldSpec } from "@/lib/library/forms";
import type { FormValues } from "@/lib/trainer/profile-form";

import { useManualSubmit } from "./use-manual-submit";

const CONTROL = "mt-1 block w-full rounded-lg border border-neutral-300 px-3 py-2 text-base";

/** A form drawn from field specs, shared by every library entry. */
export function LibraryForm({
  action,
  fields,
  label,
  submitLabel,
  id,
  initialValues = {},
}: {
  action: (state: LibraryFormState, data: FormData) => Promise<LibraryFormState>;
  fields: FieldSpec[];
  /** Names the form for screen readers. */
  label: string;
  submitLabel: string;
  /** The row being edited, or added to. */
  id?: string;
  initialValues?: FormValues;
}) {
  const [state, formAction, pending] = useActionState(action, {
    values: initialValues,
    errors: {},
    saved: 0,
  });
  const onSubmit = useManualSubmit(formAction);
  // Not from `label`: its spaces would split `aria-describedby` into several ids.
  const formId = useId();
  const { values, errors } = state;

  return (
    <form
      // A new key empties the inputs after something is added.
      key={state.saved}
      aria-label={label}
      action={formAction}
      onSubmit={onSubmit}
      noValidate
      className="mt-2 space-y-4"
    >
      {id && <input type="hidden" name="id" value={id} />}
      {errors.form && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
          {errors.form}
        </p>
      )}
      {fields.map((field) => {
        const errorId = `${formId}-${field.name}-error`;
        const props = {
          name: field.name,
          defaultValue: values[field.name] ?? "",
          maxLength: field.maxLength,
          className: CONTROL,
          "aria-invalid": errors[field.name] ? true : undefined,
          "aria-describedby": errors[field.name] ? errorId : undefined,
        };
        return (
          <div key={field.name}>
            <label className="block text-sm font-medium">
              {field.label}
              {field.kind === "select" ? (
                <select {...props}>
                  <option value="">Choose…</option>
                  {field.options?.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              ) : field.kind === "multiline" ? (
                <textarea {...props} rows={3} />
              ) : (
                <input
                  {...props}
                  type={field.kind === "date" ? "date" : undefined}
                  inputMode={
                    field.kind === "number" ? "decimal" : field.kind === "url" ? "url" : undefined
                  }
                />
              )}
            </label>
            {errors[field.name] && (
              <span id={errorId} className="mt-1 block text-sm text-red-700">
                {errors[field.name]}
              </span>
            )}
          </div>
        );
      })}
      <button
        type="submit"
        disabled={pending}
        className="bg-brand rounded-lg px-4 py-2 font-semibold text-white disabled:opacity-60"
      >
        {pending ? "Saving…" : submitLabel}
      </button>
    </form>
  );
}
