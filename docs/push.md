# Web push

A notification on the phone or computer, on top of email and WhatsApp. Those stay the reliable
channels: push is opt-in per device, best effort, and not offered by every browser.

| Who     | When                                 | Tap opens              |
| ------- | ------------------------------------ | ---------------------- |
| Trainer | A client writes (WhatsApp or in-app) | That conversation      |
| Client  | A session comes due                  | Today's plan `/client` |

Notifications name nobody and say nothing about the plan: they appear on lock screens.

## Set-up

```bash
npm run vapid   # prints a VAPID key pair
```

Set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a `mailto:` or `https:` URL).
Changing the keys ends every subscription; devices drop theirs the next time they are used, and
people turn notifications on again.

Without keys, development writes each notification to `.outbox/`, and a deployment hides the
setting. The worker is registered only in production builds, so to see the toggle locally run
`npm run build && npm start` with `EMAIL_OUTBOX_DIR=.outbox`.

## Platforms

| Platform         | Support                                                   |
| ---------------- | --------------------------------------------------------- |
| Android, desktop | Chrome, Edge and Firefox, installed or not                |
| iPhone and iPad  | iOS 16.4 or later, **only once added to the Home Screen** |
| macOS Safari     | Supported                                                 |

## Flow

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as fireup
  participant S as Push service
  B->>S: subscribe(VAPID public key)
  S-->>B: endpoint + keys
  B->>A: POST /api/push/subscriptions
  Note over A: a client writes, or a date comes due
  A->>S: POST endpoint (encrypted, VAPID signed)
  S->>B: push event, shown by sw.js
```

## Safety

- **The endpoint is untrusted input** that the server later calls. It must be HTTPS on a known
  push service (`src/lib/push/subscription.ts`), is checked again before each send, and redirects
  are not followed. A browser using some other push service cannot subscribe: add it to the list.
- **Encrypted end to end** to the device (RFC 8291); the push service cannot read the text.
- **The endpoint is a secret.** It is never logged or exported.
- **Shared devices.** A subscription belongs to the browser, so it moves to whoever saves it last.
  Signing out turns it off, and so does reaching the sign-in page.
- A tap can only open a page of this site.
- Suspended accounts receive nothing. Deleting an account deletes its subscriptions.
- At most 10 devices per account; 404 or 410 from a push service removes one.

## Sending once

- Trainers: `ClientProfile.pushedAt` is claimed with a conditional update. A conversation left
  unread is pushed again after 15 minutes if the client writes again. It is independent of the
  email setting.
- Clients: the [dispatcher](dispatch.md) claims `Occurrence.pushedAt`. A date more than 6 hours
  late is not mentioned. It costs no message quota.

## Limitations

- At most once: a failed send is logged and not retried.
- One account per browser.
- The client nudge does not wait for the email or WhatsApp message, and is sent even where the
  trainer's quota has run out.
- Two sessions at the same time make one visible notification: the second replaces the first.
- Up to 100 client nudges per dispatcher run; the rest go on the next.
- Sends are tested against a simulator and by inspecting requests, not against live push services.
