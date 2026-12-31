"use client";

import { useEffect } from "react";

import { captureInstallPrompt } from "@/lib/install";
import { registerServiceWorker } from "@/lib/service-worker";

// At module load, not in an effect: the browser may offer installation before React mounts.
if (typeof window !== "undefined") captureInstallPrompt(window);

export function ServiceWorkerRegistration() {
  useEffect(() => {
    void registerServiceWorker({
      container: "serviceWorker" in navigator ? navigator.serviceWorker : undefined,
      enabled: process.env.NODE_ENV === "production",
      version: process.env.NEXT_PUBLIC_BUILD_ID ?? "dev",
    });
  }, []);

  return null;
}
