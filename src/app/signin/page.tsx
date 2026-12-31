import type { Metadata } from "next";

import { ClearOfflinePlan } from "@/components/offline-plan";
import { ForgetPushDevice } from "@/components/push-settings";
import { SignInForm } from "@/components/sign-in-form";
import { app } from "@/lib/app";
import { googleEnabled } from "@/lib/auth/options";
import { safeCallbackPath } from "@/lib/auth/redirects";
import { signInErrorMessage } from "@/lib/auth/signin-errors";

export const metadata: Metadata = { title: "Sign in" };
// Reads the environment per request, so enabling Google needs no rebuild.
export const dynamic = "force-dynamic";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string; error?: string }>;
}) {
  const { callbackUrl, error } = await searchParams;
  const message = signInErrorMessage(error);

  return (
    <main className="mx-auto max-w-sm px-6 py-16">
      <h1 className="text-brand text-3xl font-bold tracking-tight">Sign in to {app.name}</h1>
      <p className="mt-2 text-neutral-700">For trainers, dietitians and their clients.</p>
      {message && (
        <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">
          {message}
        </p>
      )}
      <ClearOfflinePlan />
      <ForgetPushDevice />
      <SignInForm callbackUrl={safeCallbackPath(callbackUrl)} google={googleEnabled(process.env)} />
    </main>
  );
}
