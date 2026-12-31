# Installable web app and offline behaviour

One Next.js codebase serves iPhone, Android and desktop. There is no native build; a Capacitor
wrapper is an option later if app-store distribution is wanted.

## Installing

| Platform              | How                                        |
| --------------------- | ------------------------------------------ |
| Android, desktop      | Chrome or Edge: menu, then **Install app** |
| iPhone and iPad (iOS) | Safari: Share, then **Add to Home Screen** |

The trainer and client home pages also offer it: an **Install** button where the browser provides
a prompt, and the two steps in words on iOS. **Not now** is remembered on that device.

Installation needs HTTPS (or `localhost`). iOS takes the name and icon from the `apple-*` tags
in `src/app/layout.tsx` rather than relying on the manifest alone.

## What the service worker caches

fireup will hold health data, so `public/sw.js` works from an allowlist.

| Request                              | Strategy                                   |
| ------------------------------------ | ------------------------------------------ |
| Page navigation                      | Network; the static `/offline` if it fails |
| `/_next/static/*`, `/icons/*`        | Cache first (content-hashed or versioned)  |
| API calls, server component payloads | Not intercepted, never stored              |
| Non-GET requests, other origins      | Not intercepted                            |

Page HTML is never stored, so the worker cache holds no client's plan. The one thing that works
offline, a client's plan for today, is a separate, short-lived copy that the app writes and
clears itself: see [the client's side](client.md#offline).

The same worker shows [push notifications](push.md).

## Updates

The worker is registered as `/sw.js?v=<deployment id>` (the Vercel commit SHA). A new deployment
is therefore a new worker with a new cache; on activation it deletes the older ones. It takes
over immediately (`skipWaiting` and `clients.claim`), which is safe because the only cached page
is the offline one.

The worker is registered only in production builds. To try it locally:

```bash
npm run build && npm start
```

## Icons

`npm run icons` renders the PNGs in `public/icons/` from the SVG mark in
`scripts/generate-icons.mjs`. The maskable variant keeps the mark inside the safe zone Android
crops to.
