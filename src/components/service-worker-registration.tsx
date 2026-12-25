"use client";

import { useEffect } from "react";

import { registerServiceWorker } from "@/lib/service-worker";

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
