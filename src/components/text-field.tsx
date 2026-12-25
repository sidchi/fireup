import type { InputHTMLAttributes } from "react";

const INPUT = "mt-1 block w-full rounded-lg border border-neutral-300 px-3 py-2 text-base";

/** A labelled input with its error message tied to it for screen readers. */
export function TextField({
  label,
  error,
  ...input
}: InputHTMLAttributes<HTMLInputElement> & { label: string; name: string; error?: string }) {
  const errorId = `${input.name}-error`;
  return (
    <div>
      <label className="block text-sm font-medium">
        {label}
        <input
          {...input}
          className={INPUT}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
      </label>
      {error && (
        <span id={errorId} className="mt-1 block text-sm text-red-700">
          {error}
        </span>
      )}
    </div>
  );
}
