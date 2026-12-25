# fireup

[![CI](https://github.com/sidchi/fireup/actions/workflows/ci.yml/badge.svg)](https://github.com/sidchi/fireup/actions/workflows/ci.yml)

A platform for home-based trainers and dietitians with clients worldwide: schedule sessions, send
each client their workout or meal plan by email or WhatsApp at the right time, and see their replies
in one place. Installable web app (PWA) for iPhone, Android and desktop. All data in this repository
is synthetic.

**Status:** early. The app scaffold and offline shell are in place; accounts, plans and messaging
are next. See the [roadmap](ROADMAP.md).

## Quick start

Requires Node.js 22.

```bash
npm ci
npm run dev        # http://localhost:3000
```

No environment variables are required yet. [`.env.example`](.env.example) documents the optional
ones.

## Commands

| Command                      | What it does                                                 |
| ---------------------------- | ------------------------------------------------------------ |
| `npm run check`              | Lint, format check, type-check and unit tests                |
| `npm run test:coverage`      | Unit tests (Vitest) with coverage                            |
| `npm run build && npm start` | Production build and server, with the service worker enabled |
| `npm run e2e`                | Playwright on desktop and mobile viewports (build first)     |
| `npm run icons`              | Regenerate the PWA icons                                     |

For end-to-end tests, install the browser once with `npx playwright install chromium`.

## Layout

```
src/app/         routes, web app manifest, offline page, health check
src/components/  React components
src/lib/         framework-independent logic
src/test/        test harnesses (runs public/sw.js against a fake worker scope)
public/          service worker and icons
e2e/             Playwright specs
docs/            design notes
```

## Design notes

- [Installable web app and offline behaviour](docs/pwa.md)

## Deploying

`vercel.json` is ready: import the repository in Vercel and set `NEXT_PUBLIC_APP_URL` to the
deployed origin.

## License

[MIT](LICENSE)
