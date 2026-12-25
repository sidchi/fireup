import { startTransition, type FormEvent } from "react";

/**
 * React resets a form after its `action` runs, which would discard input being corrected.
 * Submitting by hand avoids that; keep `action` on the form for before it has hydrated.
 */
export function useManualSubmit(formAction: (data: FormData) => void) {
  return function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => formAction(data));
  };
}
