import type { Metadata } from "next";

import { SavedPlan } from "@/components/offline-plan";

export const metadata: Metadata = { title: "Offline" };

/** Served by the service worker when a page cannot be loaded. Must stay static. */
export default function OfflinePage() {
  return (
    <main className="mx-auto max-w-md px-6 py-24 text-center">
      <h1 className="text-2xl font-bold">You&apos;re offline</h1>
      <p className="mt-3 text-neutral-700">Check your connection, then try again.</p>
      {/* An empty href reloads the address the person was trying to reach, even without JS. */}
      <a href="" className="bg-brand mt-6 inline-block rounded-lg px-5 py-3 font-medium text-white">
        Try again
      </a>
      <SavedPlan />
    </main>
  );
}
