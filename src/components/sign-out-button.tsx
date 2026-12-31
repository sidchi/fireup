"use client";

import { signOut } from "next-auth/react";

import { clearOfflinePlan } from "@/lib/client/offline-plan";
import { forgetThisDevice } from "@/lib/push/browser";

export function SignOutButton() {
  return (
    <button
      type="button"
      className="rounded-lg border border-neutral-300 px-3 py-2 text-sm"
      onClick={() => {
        // Before the request, so it happens even if signing out fails for want of a network.
        clearOfflinePlan();
        // While still signed in, so the server can be told. It gives up after a moment.
        void forgetThisDevice().finally(() => signOut({ callbackUrl: "/" }));
      }}
    >
      Sign out
    </button>
  );
}
