"use client";

import { useEffect, useState } from "react";

import {
  disablePush,
  enablePush,
  forgetThisDevice,
  type PushEnvironment,
  pushEnvironment,
  type PushState,
  syncPush,
} from "@/lib/push/browser";

/** Notifications for this device. Renders nothing until it knows the browser can do them. */
export function PushSettings({
  publicKey,
  about,
  environment = pushEnvironment,
}: {
  publicKey: string;
  /** Finishes the sentence "Get a notification on this device when …". */
  about: string;
  environment?: () => Promise<PushEnvironment | null>;
}) {
  const [env, setEnv] = useState<PushEnvironment | null>(null);
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    void (async () => {
      const found = await environment();
      if (!current) return;
      if (!found) return setState("unsupported");
      setEnv(found);
      const next = await syncPush(found, publicKey).catch(() => "off" as const);
      if (current) setState(next);
    })();
    return () => {
      current = false;
    };
  }, [publicKey, environment]);

  if (!env || !state || state === "unsupported") return null;

  async function change(action: () => Promise<PushState>) {
    setBusy(true);
    setFailed(false);
    try {
      setState(await action());
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="push-heading" className="mt-8">
      <h2 id="push-heading" className="font-semibold">
        Notifications
      </h2>
      <p className="mt-1 text-sm">
        {state === "on" && "On for this device."}
        {state === "off" && `Get a notification on this device when ${about}.`}
        {state === "blocked" &&
          "Blocked. Allow notifications for this site in your browser settings, then reload."}
      </p>
      {state !== "blocked" && (
        <button
          type="button"
          disabled={busy}
          className="mt-2 rounded-lg border border-neutral-300 px-3 py-2 text-sm"
          onClick={() =>
            void change(() => (state === "on" ? disablePush(env) : enablePush(env, publicKey)))
          }
        >
          {state === "on" ? "Turn off notifications" : "Turn on notifications"}
        </button>
      )}
      {failed && (
        <p role="alert" className="mt-2 text-sm text-red-800">
          That did not work. Please try again.
        </p>
      )}
    </section>
  );
}

/** On the sign-in page: whoever signs in next may not be who turned notifications on. */
export function ForgetPushDevice() {
  useEffect(() => void forgetThisDevice(), []);
  return null;
}
