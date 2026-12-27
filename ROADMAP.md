# Roadmap: fireup

Platform for trainers and dietitians to plan sessions and communicate with clients over email and WhatsApp, record client replies, and track adherence. PWA for iPhone, Android and web. All data is synthetic. Each item is one PR. The daily pipeline takes the first unchecked item.

- [x] 1. Scaffold: Next.js 15 + TypeScript PWA (manifest, icons, service worker shell, installable), Tailwind, ESLint/Prettier, Vitest, Playwright, GitHub Actions CI, README, .env.example, Vercel config
- [x] 2. Data model: Prisma schema (User with roles TRAINER/CLIENT/ADMIN, TrainerProfile, ClientProfile, Invite, Channel with consent, Plan, Session, SessionItem, Attachment, Message, Reply), SQLite dev / Postgres prod, seed with synthetic trainers and clients
- [x] 3. Auth and roles: NextAuth (email magic link, Google), role-based route and API guards, admin bootstrap, tests
- [x] 4. Trainer onboarding: registration, profile (specialty: trainer/dietitian), time zone, branding, business hours
- [x] 5. Client invites: invite by email/WhatsApp link, expiry and revocation, client accepts, adds email and WhatsApp number, OTP verification, consent capture per channel
- [x] 6. Content library: exercises (name, sets/reps, notes, YouTube link with validation and preview), food items (macros, notes), reusable templates
- [x] 7. Plan builder: compose a session plan from library items, upload files (PDF/images) to Vercel Blob with size/type limits and per-client access
- [x] 8. Scheduling: recurring and one-off session schedule per client, time zones and DST, calendar view, skip/reschedule
- [x] 9. Messaging core: provider-agnostic channel interface, message queue with idempotency keys, retries with backoff, dead-letter, delivery status, local simulator providers
- [x] 10. Email channel: Resend adapter, plan rendering (HTML + text), unsubscribe, bounce handling
- [x] 11. WhatsApp channel: Cloud API adapter, template messages and 24-hour window handling, media attachments, delivery receipts via webhook
- [x] 12. Inbound replies: WhatsApp webhook (signature verification, dedupe), match reply to client and latest session, store text/media, STOP/opt-out handling
- [ ] 13. Trainer inbox: threaded conversation per client, unread counts, reply from the platform, notify trainer (push/email) on new client reply
- [ ] 14. Dispatcher: Vercel Cron route that sends due sessions, exactly-once under concurrency, quotas per trainer, observability
- [ ] 15. Client experience: client web/PWA view of today's plan, mark done, quick reply, history; works offline for the current plan
- [ ] 16. Adherence and progress: completion tracking, streaks, weight/measurements log, trainer dashboard per client
- [ ] 17. Admin: user and trainer management, plan and quota controls, message and failure monitoring, abuse tools, audit log
- [ ] 18. Billing: trainer plans (free/pro), Stripe subscription (test mode), quota enforcement
- [ ] 19. Privacy and data rights: consent records, export and account deletion for every role, retention policy, audit trail
- [ ] 20. Web push notifications and PWA polish (install prompts, iOS home-screen caveats, offline shell)
- [ ] 21. Internationalization and time zones: English plus Hindi, locale-aware dates, RTL-ready layout
- [ ] 22. Observability and performance budgets: structured logs, request IDs, query-count and bundle budgets, Lighthouse CI
- [ ] 23. E2E (Playwright) and accessibility across the three roles on mobile and desktop viewports
- [ ] 24. Polish: architecture diagram, screenshots, demo mode with sample data, README walkthrough, v1.0 release

Notes for the pipeline: stack depth cap for this repo is 6 open PRs (Sid reviews in batches during the 3-day push). Never use real client data, real phone numbers or real provider credentials; all provider calls go through simulators in tests.
