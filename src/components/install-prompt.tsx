"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import {
  installPrompt,
  isIos,
  isStandalone,
  onInstallPromptChange,
  showInstallPrompt,
} from "@/lib/install";

const DISMISSED_KEY = "fireup.install.dismissed";

/** Browser storage can throw (private modes, blocked cookies); the card then just returns. */
function wasDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberDismissal() {
  try {
    localStorage.setItem(DISMISSED_KEY, "1");
  } catch {}
}

export function InstallPrompt() {
  const prompt = useSyncExternalStore(onInstallPromptChange, installPrompt, () => null);
  // Decided after mounting: the server knows neither the device nor what was dismissed.
  const [device, setDevice] = useState<{ ios: boolean } | null>(null);
  useEffect(() => {
    if (!isStandalone(window) && !wasDismissed()) setDevice({ ios: isIos(navigator) });
  }, []);

  if (!device || (!prompt && !device.ios)) return null;

  return (
    <section aria-label="Install the app" className="mb-4 rounded-xl border border-neutral-300 p-4">
      {prompt ? (
        <p>Install fireup to open it from your home screen.</p>
      ) : (
        <p>
          To install fireup on iPhone or iPad, tap <strong>Share</strong> in Safari, then{" "}
          <strong>Add to Home Screen</strong>. Notifications work only in the installed app.
        </p>
      )}
      <div className="mt-3 flex gap-3">
        {prompt && (
          <button
            type="button"
            className="bg-brand rounded-lg px-3 py-2 text-sm font-medium text-white"
            onClick={() => void showInstallPrompt()}
          >
            Install
          </button>
        )}
        <button
          type="button"
          className="rounded-lg border border-neutral-300 px-3 py-2 text-sm"
          onClick={() => {
            rememberDismissal();
            setDevice(null);
          }}
        >
          Not now
        </button>
      </div>
    </section>
  );
}
