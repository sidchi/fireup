import type { NextConfig } from "next";

/**
 * Baseline headers for every response. A Content-Security-Policy is deliberately not here yet:
 * Next.js inlines bootstrap scripts, so a useful CSP needs per-request nonces from middleware.
 */
export const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
] as const;

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  env: {
    // Identifies the deployment. It versions the service worker's cache (public/sw.js).
    NEXT_PUBLIC_BUILD_ID:
      process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.npm_package_version ?? "dev",
  },
  async headers() {
    return [
      { source: "/:path*", headers: [...securityHeaders] },
      // The address holds the invite token, so it must not be sent on as a referrer.
      { source: "/invite/:token", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
      {
        source: "/unsubscribe/:token",
        headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
      },
      // Browsers must revalidate the worker itself, or a fix to it can be stuck in HTTP cache.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
    ];
  },
};

export default nextConfig;
