import type { MetadataRoute } from "next";

import { app } from "@/lib/app";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: app.name,
    short_name: app.name,
    description: app.description,
    start_url: "/",
    scope: "/",
    display: "standalone",
    theme_color: app.themeColor,
    background_color: app.backgroundColor,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      // Android crops maskable icons to the device's shape; this one has a wider safe zone.
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
