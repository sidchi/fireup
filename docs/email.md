# Email channel

Plans are emailed through [Resend](https://resend.com), behind the same `ChannelProvider`
interface as every other channel (see [messaging](messaging.md)). The code is in
`src/lib/messaging/email/`.

| File             | Does                                                     |
| ---------------- | -------------------------------------------------------- |
| `plan-email.ts`  | `enqueuePlanEmail`: one email for one date of a session  |
| `render.ts`      | The HTML and plain text versions, from plain data        |
| `resend.ts`      | The provider adapter and its error classification        |
| `unsubscribe.ts` | Signed links and the one-click endpoint                  |
| `webhook.ts`     | Signature check, then deliveries, bounces and complaints |

Nothing queues a plan email on a schedule yet: that is the dispatcher, roadmap item 14.

## Rendering

The email is rendered when it is queued and stored on the message (`body` and `html`). Resend
rejects a repeated idempotency key whose request differs, so a retry has to send exactly what the
first attempt sent, even if the trainer has edited the session in between. It also means the row
records what the client was actually sent.

Times are shown in the client's time zone. Everything typed by a person is HTML-escaped. Attached
files are not put in the email: each is a link that goes through sign-in, so a forwarded email
grants nothing.

## Errors

| Resend answers                  | The queue treats it as | Why                                     |
| ------------------------------- | ---------------------- | --------------------------------------- |
| 429, concurrent key             | transient              | Not accepted; try later                 |
| 401, 403                        | transient              | Our key or domain: fix it, then it goes |
| 408, 5xx, timeout, no id        | unknown                | Retried, as the key deduplicates        |
| Other 4xx, key reused (changed) | permanent              | Would be refused again                  |

## Unsubscribe

Each email carries a footer link and the `List-Unsubscribe` headers of
[RFC 8058](https://www.rfc-editor.org/rfc/rfc8058), which mail apps show as their own button.

- The token is the channel id signed with `NEXTAUTH_SECRET`. No table, and no expiry. Rotating the
  secret breaks the links in mail already sent.
- The footer link opens a page with a button. Opening it changes nothing, because mail scanners
  follow links.
- Unsubscribing opts the address out for **every** trainer and records a `REVOKED` consent event
  for each one that had consent. Messages already queued are blocked at send time.
- The page shows no name or address, and answers the same whether or not the channel exists.

## Bounces and complaints

Create a webhook in Resend pointing at `<origin>/api/webhooks/resend` for `email.delivered`,
`email.bounced`, `email.complained`, `email.failed` and `email.suppressed`, and set its signing
secret as `RESEND_WEBHOOK_SECRET`. Until it is set the route answers 503, so Resend retries.

| Event                           | Message     | Address                        |
| ------------------------------- | ----------- | ------------------------------ |
| delivered                       | `DELIVERED` |                                |
| bounced (permanent), suppressed | `FAILED`    | Marked `bouncedAt`; not mailed |
| bounced (other), failed         | `FAILED`    |                                |
| complained                      |             | Opted out, as by unsubscribing |

Bounces and complaints are matched by address, so they also count for sign-in mail and for a send
whose result has not been recorded yet. A bounce older than the address's last verification is
ignored.

## Limitations

- A bounced address is cleared only by verifying it again, through a new invite. Opting back in
  after unsubscribing has no screen yet.
- Replies to plan emails are not captured; replies are a WhatsApp feature (item 12).
- The client has to sign in to open an attached file.
