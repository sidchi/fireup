import type { Metadata } from "next";

import { authSecret } from "@/lib/auth/options";
import { readUnsubscribeToken } from "@/lib/messaging/email/unsubscribe";

export const metadata: Metadata = { title: "Unsubscribe", robots: { index: false } };
export const dynamic = "force-dynamic";

/**
 * Asks before unsubscribing, because mail scanners follow links. It shows no name or address:
 * whoever holds a forwarded email learns nothing new.
 */
export default async function UnsubscribePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ done?: string }>;
}) {
  const { token } = await params;
  const { done } = await searchParams;
  const secret = authSecret(process.env);
  const valid = Boolean(secret && readUnsubscribeToken(secret, token));

  return (
    <main className="mx-auto max-w-sm px-6 py-16">
      <h1 className="text-brand text-3xl font-bold tracking-tight">Unsubscribe</h1>
      {!valid ? (
        <p className="mt-4">This unsubscribe link is not valid. Use the link in a recent email.</p>
      ) : done ? (
        <p role="status" className="mt-4">
          You are unsubscribed. No more plans will be emailed to this address.
        </p>
      ) : (
        <form method="post" action={`/api/unsubscribe/${encodeURIComponent(token)}`}>
          <p className="mt-4">
            Stop emailing workout and meal plans to this address? This applies to every trainer and
            dietitian using it.
          </p>
          <input type="hidden" name="from" value="page" />
          <button
            type="submit"
            className="bg-brand mt-6 rounded-lg px-4 py-2 font-medium text-white"
          >
            Unsubscribe
          </button>
        </form>
      )}
    </main>
  );
}
