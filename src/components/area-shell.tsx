import Link from "next/link";
import type { ReactNode } from "react";

import { app } from "@/lib/app";

import { SignOutButton } from "./sign-out-button";

/** Frame shared by the signed-in areas. */
export function AreaShell({
  title,
  userName,
  children,
}: {
  title: string;
  userName: string;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      <header className="flex items-center justify-between gap-4">
        <p className="text-brand text-lg font-bold">{app.name}</p>
        <div className="flex items-center gap-4">
          <Link href="/account/privacy" className="text-sm underline">
            Privacy and data
          </Link>
          <SignOutButton />
        </div>
      </header>
      <h1 className="mt-8 text-3xl font-bold tracking-tight">{title}</h1>
      <p className="mt-1 text-neutral-600">Signed in as {userName}</p>
      <div className="mt-6 text-neutral-700">{children}</div>
    </main>
  );
}
