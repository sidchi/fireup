import type { Metadata } from "next";
import Link from "next/link";

import { ClearOfflinePlan } from "@/components/offline-plan";

export const metadata: Metadata = { title: "Account deleted" };

export default function AccountDeletedPage() {
  return (
    <main className="mx-auto max-w-sm px-6 py-16">
      <h1 className="text-brand text-3xl font-bold tracking-tight">Account deleted</h1>
      <p className="mt-3 text-neutral-700">Your account and its data have been removed.</p>
      {/* The device may still hold today's plan. */}
      <ClearOfflinePlan />
      <p className="mt-6">
        <Link href="/" className="underline">
          Home
        </Link>
      </p>
    </main>
  );
}
