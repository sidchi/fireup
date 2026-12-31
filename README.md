# fireup

[![CI](https://github.com/sidchi/fireup/actions/workflows/ci.yml/badge.svg)](https://github.com/sidchi/fireup/actions/workflows/ci.yml)

A platform for home-based trainers and dietitians with clients worldwide: schedule sessions, send
each client their workout or meal plan by email or WhatsApp at the right time, and see their replies
in one place. Installable web app (PWA) for iPhone, Android and desktop. All data in this repository
is synthetic.

**Status:** early. The app scaffold, offline shell, data model, sign-in with roles, trainer
onboarding, client invites, the content library, the plan builder, scheduling, the message queue,
the email and WhatsApp channels, inbound replies, the trainer inbox and the dispatcher that sends
plans on time, the client's own view, adherence and progress tracking, the admin area, billing and
privacy rights (consent, export, deletion, retention) and web push are in place; Hindi and locale
support is next. See the
[roadmap](ROADMAP.md).

## Quick start

Requires Node.js 22.

```bash
npm ci             # also generates the Prisma client
npm run db:deploy  # create the local SQLite database
npm run db:seed    # synthetic trainers and clients
npm run dev        # http://localhost:3000
```

No environment variables are required locally. [`.env.example`](.env.example) documents the
optional ones.

To sign in, enter any address at `/signin` (seeded ones such as `tara.trainer@example.com` work),
then open the link in the JSON file written to `.outbox/`. Nothing is emailed.

Uploaded files are kept in `.uploads/`. To compose a session, open a client's **Plans** from the
clients page.

To try an invite, sign in as a trainer, open **Clients and invites**, and open the link it shows in a
private window. The one-time codes (email and simulated WhatsApp) land in `.outbox/` too.

## Commands

| Command                      | What it does                                                 |
| ---------------------------- | ------------------------------------------------------------ |
| `npm run check`              | Lint, format check, type-check and unit tests                |
| `npm run test:coverage`      | Unit tests (Vitest) with coverage                            |
| `npm run build && npm start` | Production build and server, with the service worker enabled |
| `npm run e2e`                | Playwright on desktop and mobile viewports (build first)     |
| `npm run icons`              | Regenerate the PWA icons                                     |
| `npm run vapid`              | Generate web push keys                                       |
| `npm run db:migrate`         | Create a SQLite migration after a schema change              |
| `npm run db:sync-postgres`   | Regenerate the Postgres schema from the SQLite one           |

For end-to-end tests, install the browser once with `npx playwright install chromium`.

## Layout

```
src/app/         routes, web app manifest, offline page, health check
src/components/  React components
src/lib/         framework-independent logic
prisma/          schema, migrations (SQLite and Postgres) and seed
src/test/        test harnesses (service worker scope, throwaway databases)
public/          service worker and icons
e2e/             Playwright specs
docs/            design notes
```

## Design notes

- [Data model](docs/data-model.md)
- [Sign-in and access control](docs/auth.md)
- [Trainer onboarding](docs/onboarding.md)
- [Client invites, verification and consent](docs/invites.md)
- [Content library](docs/library.md)
- [Plan builder and attachments](docs/plans.md)
- [Scheduling, time zones and the calendar](docs/scheduling.md)
- [Messaging core: queue, retries and delivery status](docs/messaging.md)
- [Email channel: rendering, unsubscribe and bounces](docs/email.md)
- [WhatsApp channel: the 24-hour window, templates, files and receipts](docs/whatsapp.md)
- [Trainer inbox: unread, replying, notifications and client files](docs/inbox.md)
- [Dispatcher: sending on time, quotas and observability](docs/dispatch.md)
- [Client view: today's plan, marking done, messages and offline](docs/client.md)
- [Adherence, streaks and measurements](docs/progress.md)
- [Administration: suspension, quotas, delivery health and the audit log](docs/admin.md)
- [Billing: plans, Stripe test mode and the simulator](docs/billing.md)
- [Privacy: consent, export, deletion and retention](docs/privacy.md)
- [Installable web app and offline behaviour](docs/pwa.md)
- [Web push notifications](docs/push.md)

## Deploying

`vercel.json` is ready: import the repository in Vercel and set `NEXT_PUBLIC_APP_URL` to the
deployed origin and `DATABASE_URL` to a Postgres database (for Neon, the pooled URL, plus
`DIRECT_URL` with the direct one). Sign-in also needs `NEXTAUTH_URL`, `NEXTAUTH_SECRET`,
`RESEND_API_KEY` and `EMAIL_FROM` (Google is optional). For bounce handling, add
`RESEND_WEBHOOK_SECRET` ([email setup](docs/email.md#bounces-and-complaints)). For attachments, connect a **private**
Vercel Blob store to the project. WhatsApp needs a Meta Business
account and the variables in [WhatsApp set-up](docs/whatsapp.md#set-up). The Vercel build applies pending
migrations, so give preview deployments their own database or Neon branch.

Plans are sent by the [dispatcher](docs/dispatch.md): set `CRON_SECRET`, and have it called every
five minutes. The cron in `vercel.json` is daily, the most a Hobby plan allows.

Paid plans are optional: see [billing set-up](docs/billing.md#set-up). So are notifications: see
[web push set-up](docs/push.md#set-up).

## License

[MIT](LICENSE)
