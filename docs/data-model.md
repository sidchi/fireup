# Data model

`prisma/schema.prisma` is the source of truth. This page explains its shape.

```mermaid
erDiagram
  User ||--o| TrainerProfile : "is a trainer"
  TrainerProfile ||--o{ BusinessHours : "opens"
  User ||--o{ ClientProfile : "is a client"
  User ||--o{ Channel : "reachable on"
  User ||--o{ Account : "signs in with"
  TrainerProfile ||--o{ ClientProfile : has
  TrainerProfile ||--o{ Invite : sends
  Invite |o--o| ClientProfile : creates
  Invite ||--o{ InviteVerification : "is proven by"
  ClientProfile ||--o{ ConsentEvent : grants
  Channel ||--o{ ConsentEvent : "for"
  ClientProfile ||--o{ Plan : follows
  ClientProfile ||--o{ Measurement : "is measured"
  Plan ||--o{ Session : schedules
  Session ||--o| Schedule : repeats
  Session ||--o{ Occurrence : "happens on"
  Session ||--o{ SessionItem : contains
  Session ||--o{ Attachment : contains
  ClientProfile ||--o{ Message : receives
  ClientProfile ||--o{ Reply : sends
  Message |o--o{ Reply : "answered by"
  Occurrence ||--o{ Dispatch : "queued by"
  TrainerProfile ||--o{ Dispatch : "is charged"
  TrainerProfile ||--o{ MessageUsage : "uses per month"
  TrainerProfile ||--o| BillingAccount : "pays through"
```

## Tenancy

`ClientProfile` is one trainer's relationship with one person. Plans, sessions, messages, replies
and consent all hang off it, so "what may this trainer see?" has one answer: rows reachable from
their own client profiles. A person with both a trainer and a dietitian has two profiles, and
neither professional sees the other's data.

## Addresses and consent

Two different questions are stored separately.

- **Can this address be reached at all?** `Channel` belongs to the person: `verifiedAt` (OTP or
  magic link), `optedOutAt` (STOP, unsubscribe or a spam complaint, which silences every trainer)
  `bouncedAt` (mail to it was permanently refused). On WhatsApp, `lastInboundAt` records when
  the person last wrote, which opens the [24-hour window](whatsapp.md#the-24-hour-window).
- **May this trainer use it?** `ConsentEvent` is an append-only log per client profile and channel.
  The latest event wins, and a tie goes to the revocation.

`sendBlockReason` in `src/lib/consent.ts` combines both and fails closed. Every outbound send has to
go through it.

## Never the wrong person

Sending one client's plan to another is the worst bug this product can have, so the database
prevents it rather than the application. `Message`, `Reply` and `ConsentEvent` carry `userId` and
reference both `ClientProfile(id, userId)` and `Channel(id, userId)` with composite foreign keys.
A row that pairs a client profile with someone else's phone number cannot be inserted.

A `Reply` written in the app has no channel. A composite foreign key with a null column is not
checked, so for those rows `userId` is tied to the client by the profile's key alone.

Not enforced by the database: that a message's `sessionId` belongs to the same client profile.
`enqueueMessage` checks it ([messaging](messaging.md)).

## Deletion

| Deleting           | Removes                                                             | Keeps                          |
| ------------------ | ------------------------------------------------------------------- | ------------------------------ |
| A client's `User`  | Profiles, channels, consent, plans, messages, replies, measurements | Trainers                       |
| A trainer's `User` | Their clients' profiles and everything under them                   | The clients' own accounts      |
| A `Session`        | Its schedule, dates, items and attachment rows                      | Messages and replies, unlinked |

Stored files are not rows. Deleting a file, session or plan in the [plan builder](plans.md) removes
the blobs too; account deletion (item 19) must do the same.

## SQLite and Postgres

Development and tests use SQLite; production uses Postgres. `prisma/postgres/schema.prisma` is
generated (`npm run db:sync-postgres`), each provider has its own migrations, and CI fails if either
drifts. The suite runs against both. The cost is writing two migrations for every schema change,
and staying within features both databases have.

## Choices to revisit

- `Session` is the content of a workout or meal; `Schedule` and `Occurrence` say when
  ([scheduling](scheduling.md)). Logins are signed cookies, so they need no table of the same
  name; [sign-in](auth.md) adds only `Account`, `VerificationToken` and `RateLimitWindow`.
- One account per email address and phone number. Family members sharing a number cannot each have
  their own; inbound replies could not be attributed otherwise.
- `SessionItem` copies content instead of pointing at a library entry, so history stays accurate.

The trainer's content library (`Exercise`, `Food`, `Template`, `TemplateItem`) is described in
[library.md](library.md).
