"use client";

import { signOut } from "next-auth/react";

import { clearOfflinePlan } from "@/lib/client/offline-plan";

export function SignOutButton() {
  return (
    <button
      type="button"
      className="rounded-lg border border-neutral-300 px-3 py-2 text-sm"
      onClick={() => {
        // Before the request, so it happens even if signing out fails for want of a network.
        clearOfflinePlan();
        void signOut({ callbackUrl: "/" });
      }}
    >
      Sign out
    </button>
  );
}
