"use client";

import { signIn } from "next-auth/react";
import { useState, type FormEvent } from "react";

export function SignInForm({ callbackUrl, google }: { callbackUrl: string; google: boolean }) {
  const [sending, setSending] = useState(false);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = new FormData(event.currentTarget).get("email");
    setSending(true);
    // Navigates away, to the "check your email" page or back here with an error.
    void signIn("email", { email, callbackUrl }).finally(() => setSending(false));
  }

  return (
    <div className="mt-8 space-y-4">
      <form onSubmit={onSubmit} className="space-y-3">
        <label className="block text-sm font-medium">
          Email address
          <input
            name="email"
            type="email"
            autoComplete="email"
            required
            className="mt-1 block w-full rounded-lg border border-neutral-300 px-3 py-2 text-base"
          />
        </label>
        <button
          type="submit"
          disabled={sending}
          className="bg-brand w-full rounded-lg px-4 py-2 font-semibold text-white disabled:opacity-60"
        >
          {sending ? "Sending…" : "Email me a sign-in link"}
        </button>
      </form>
      {google && (
        <button
          type="button"
          onClick={() => void signIn("google", { callbackUrl })}
          className="w-full rounded-lg border border-neutral-300 px-4 py-2 font-semibold"
        >
          Continue with Google
        </button>
      )}
    </div>
  );
}
