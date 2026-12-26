# WhatsApp channel

Plans go out through Meta's WhatsApp Cloud API, on the same [queue](messaging.md) as email. The
code is in `src/lib/messaging/whatsapp/`. Without credentials, development uses a simulator that
writes each message to `.outbox/`.

## The 24-hour window

WhatsApp lets a business send free-form messages only for 24 hours after the person last wrote to
it. Outside that window it accepts approved templates only.

```mermaid
flowchart LR
  Q[Message queued<br/>text and template] --> W{Client wrote in the<br/>last 23h 55m?}
  W -- yes --> F[Free-form text or file]
  W -- no --> T{Has a template?}
  T -- yes --> S[Template message]
  T -- no --> X[FAILED: window-closed]
```

- The window is judged **when the message is sent**, not when it is queued. Each message stores
  both forms, so a retry hours later still goes out in a form Meta accepts.
- It closes five minutes early here, so a send near the edge does not arrive after it has shut.
- It belongs to the platform's one business number, so a client writing opens it for every
  trainer of theirs.
- The webhook records the time of each inbound message on the channel (`lastInboundAt`).

A closed-window message cannot carry line breaks in its variables, so the template holds a
one-line summary of the session and asks the client to reply for the full plan.

## Templates

Create these in WhatsApp Manager, in language `en`, with exactly this text
(`whatsapp/templates.ts` is the source):

| Name                   | Category       | Header   |
| ---------------------- | -------------- | -------- |
| `fireup_session_plan`  | Utility        | none     |
| `fireup_plan_document` | Utility        | Document |
| `fireup_plan_image`    | Utility        | Image    |
| `fireup_code`          | Authentication | none     |

Bodies (`fireup_code` uses Meta's fixed wording, with a "copy code" button):

```text
fireup_session_plan
Hi {{1}}, here is your {{2}} plan from {{3}} for {{4}}: {{5}}
Reply to this message for the full plan, or reply STOP to opt out.

fireup_plan_document
Your file for {{1}} from {{2}} is attached. Reply STOP to opt out.

fireup_plan_image
Your picture for {{1}} from {{2}} is attached. Reply STOP to opt out.
```

## Files

Each attachment is its own message. The bytes are uploaded to Meta and sent by media id. The API
also accepts a public link, which would put a client's plan on a URL anyone could open. JPEG and
PNG travel as images; PDF and WebP as documents. A file removed after queueing fails its message
(`media-gone`) instead of sending a caption with nothing attached.

## Sending once

The Cloud API has no idempotency key, so a send with an unknown outcome is not repeated. Every
message does carry the queue's key in `biz_opaque_callback_data`, which Meta echoes in status
webhooks. A status therefore settles a message whose response was lost: a dead letter becomes
`SENT` or better, and nobody has to resend it.

## Errors

Only Meta's numeric code is stored (`wa-131047`), never its message.

| Meta answers                                                 | The queue treats it as |
| ------------------------------------------------------------ | ---------------------- |
| Throttling, outages, token, account, payment, template state | transient              |
| `1`, `131000`, 5xx without a known code, timeout             | unknown                |
| Bad recipient or parameters, window closed, anything else    | permanent              |
| Any failure of a media upload that would be unknown          | transient              |

## Webhook

Point the app's WhatsApp webhook at `<origin>/api/webhooks/whatsapp`, subscribed to `messages`.

- Meta first sends a `GET` with `WHATSAPP_VERIFY_TOKEN`, which you choose.
- Every `POST` must carry a valid `X-Hub-Signature-256`, keyed with the app secret
  (`WHATSAPP_APP_SECRET`). Until that is set the route answers 503, so Meta retries.
- Statuses move a message forward only: redelivered and out-of-order events change nothing.
- Events for another phone number id are ignored.

## Replies

```mermaid
flowchart TD
  M[Inbound message, signature verified] --> D{Stored already?}
  D -- yes --> I[Ignore: a redelivery]
  D -- no --> K{STOP or START?}
  K --> C[Apply to the number] --> W{Whose is it?}
  K -- neither --> W
  W -- quoted one of ours --> P[That message's client and session]
  W -- otherwise --> L[Whoever last sent before they wrote]
  W -- never sent --> O[Their only trainer, else nobody]
```

- **What is stored:** text, captions, button and list choices, reactions, photos, documents, voice
  notes and short videos. Locations and contact cards are not kept; the trainer sees that
  something arrived.
- **One trainer only.** All trainers share the business number, so a reply is stored for one
  relationship, never copied to both. With two trainers and nothing to go on, it is not stored.
- **Verified numbers only.** Anything from a number nobody has proven is theirs is dropped.
- **Limits per number, per day:** 500 replies and 30 files.

### STOP and START

The message must be the keyword alone (`STOP`, `STOP ALL`, `UNSUBSCRIBE`, `OPT OUT`), so "stop
the squats" reaches the trainer.

- `STOP` opts the number out for **every** trainer and records the withdrawal of consent. Queued
  messages are blocked when the worker reaches them.
- `START` (or `UNSTOP`) restores only what a keyword withdrew. Consent withdrawn another way
  stays withdrawn.
- A redelivered `STOP` does not undo a later `START`, and a `START` written before the latest
  `STOP` but delivered after it changes nothing.

### Files

Meta's webhook carries only a media id. The reply is stored and Meta answered first; the file is
downloaded afterwards (`whatsapp/media.ts`).

- The type is read from the first bytes, not from what was declared. Only images, PDF, audio and
  MP4 or 3GP video are kept, up to 16 MB.
- The access token is sent only to Meta's own hosts.
- Files go to the private [file store](plans.md) under random keys.
- A download that fails for a passing reason stays waiting (`providerMediaId` set);
  `fetchReplyMedia` without ids retries them. Nothing schedules that yet (roadmap item 14).

### Trying it locally

```bash
export WHATSAPP_APP_SECRET=local-secret
npm run dev
# in another shell, with the same variable set
npm run whatsapp:reply -- +447700900001 "Done for today"
```

The number must belong to a verified client. Without Meta credentials, files are noted but not
downloaded.

## Set-up

| Variable                   | What                                                   |
| -------------------------- | ------------------------------------------------------ |
| `WHATSAPP_ACCESS_TOKEN`    | A system user token with `whatsapp_business_messaging` |
| `WHATSAPP_PHONE_NUMBER_ID` | The business number's id (not the number)              |
| `WHATSAPP_APP_SECRET`      | The Meta app's secret, to check webhook signatures     |
| `WHATSAPP_VERIFY_TOKEN`    | Any long random string, for the webhook handshake      |
| `WHATSAPP_API_VERSION`     | Optional Graph API version; defaults to `v27.0`        |

This needs a Meta Business account, a verified number and the four approved templates.

## Limitations

- Nothing here has run against Meta's servers: tests use a fake Graph API.
- `STOP` gets no confirmation message back, and templates mention `STOP` but not `START`.
- A reply that quotes nothing goes to whoever wrote last, which can be the wrong one of a
  client's two trainers.
- Stored files are not shown yet (roadmap item 13), and account deletion must remove them
  (item 19).
- Numbers are matched exactly. Meta reports some countries' numbers (Argentina, Mexico, Brazil)
  in a slightly different form, and can omit the number for users with a WhatsApp username; such
  a client looks as if they have not written, so they get templates.
- Attachments are uploaded again on every attempt.
