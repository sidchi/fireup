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
- Replies are not stored and STOP is not acted on yet. Both are roadmap item 12, which must land
  before real clients are messaged.
- Numbers are matched exactly. Meta reports some countries' numbers (Argentina, Mexico, Brazil)
  in a slightly different form, and can omit the number for users with a WhatsApp username; such
  a client looks as if they have not written, so they get templates.
- Attachments are uploaded again on every attempt.
