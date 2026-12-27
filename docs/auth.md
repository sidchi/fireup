# Sign-in and access control

NextAuth 4 with two ways in: a single-use email link, and Google when it is configured. No
passwords. Clients arrive through [invite links](invites.md); once their user exists, the same
sign-in finds it by email.

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as /api/auth
  participant DB
  participant M as Mailer
  B->>A: email address
  A->>DB: count against rate limit
  A->>DB: store hash of one-time token
  A->>M: link (15 minutes)
  B->>A: open link
  A->>DB: delete token (redeem), find or create user
  A-->>B: session cookie holding the user id
```

## Guards

| Where         | Use                               | Signed out   | Wrong role |
| ------------- | --------------------------------- | ------------ | ---------- |
| Page          | `requireRole("/path", "TRAINER")` | to `/signin` | 404        |
| API route     | `withRole(["TRAINER"], handler)`  | 401          | 403        |
| Server action | `requireRole` inside the action   | to `/signin` | 404        |
| Role-neutral  | `getCurrentUser()`                | `null`       |            |

- **The role is read from the database on every request.** The cookie only says who the person is,
  so demoting or deleting an account takes effect on the next request, at the cost of one indexed
  query.
- **No middleware.** The check sits next to the data it protects, in each page and route. A test
  (`guards.test.ts`) fails if a new page, route or action file is neither guarded nor listed as public.
- **Roles do not inherit.** An admin cannot open trainer or client areas: running the service is not
  a reason to read health data.
- **State-changing API calls must be same-origin.** `withRole` checks `Origin` on top of the
  cookie's `SameSite=Lax`.

Role alone does not decide which rows someone may see. Every query for a trainer's data must also be
scoped to their own `ClientProfile`s (see the [data model](data-model.md)).

## Safeguards on sign-in

- One address can request 5 links per 15 minutes. The counter is incremented in the database, so it
  holds across server instances, and stores a hash rather than the address.
- Redeeming a link deletes it, so it works once, even if two requests race.
- Google is accepted only when it reports the address as verified. It is not linked automatically to
  an existing account with the same email; that person is told to use an email link.
- Provider access and refresh tokens are not stored.
- Auth logs carry an error code and class only, never addresses or tokens.
- After sign-in, only paths on this site are followed.

## The first admin

Set `ADMIN_EMAILS` and sign in with one of those addresses. That account becomes the admin if no
admin exists yet; afterwards the variable does nothing. Use an address that is not also a trainer or
client, because such accounts are never promoted. Further admins are managed in the
[admin area](admin.md#roles), where accounts can also be suspended.

## Email

Sign-in links go through the `Mailer` interface: Resend when `RESEND_API_KEY` and `EMAIL_FROM` are
set, otherwise a JSON file in `.outbox/` (development and tests only). A deployment with neither
fails to send and says so.

## Known limits

- The rate limit is per address. Someone rotating through many addresses is not stopped here; that
  needs a per-IP rule at the edge before launch.
- Fixed windows allow a short burst of up to twice the limit at a window boundary.
- Some mail scanners open links before the recipient does, which spends them. If that shows up, the
  fix is an intermediate "confirm sign-in" page.
- There is no "sign out everywhere": a stolen cookie stays valid for up to 30 days unless the
  account is deleted.
