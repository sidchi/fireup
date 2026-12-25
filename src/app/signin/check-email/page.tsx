import type { Metadata } from "next";

export const metadata: Metadata = { title: "Check your email" };

export default function CheckEmailPage() {
  return (
    <main className="mx-auto max-w-sm px-6 py-16">
      <h1 className="text-brand text-3xl font-bold tracking-tight">Check your email</h1>
      <p className="mt-4 text-neutral-700">
        We sent you a sign-in link. It works once and expires in 15 minutes.
      </p>
    </main>
  );
}
