# Trainer inbox

One conversation per client at `/trainer/inbox`: what was sent to them for this trainer (plans and
replies) and what was [matched back](whatsapp.md#replies), oldest first. The code is in
`src/lib/inbox/`.

## Unread

A reply is unread until it has been on screen. The page asks the browser to mark exactly the ids it
showed, rather than marking them while it renders: a prefetch cannot mark anything, and a reply
that arrives while the page is open stays unread.

## Writing back

A reply goes on the [message queue](messaging.md) like a plan does, so consent, `STOP`, the
24-hour window and delivery status apply without a second code path. It is then sent at once, by
running the worker for that one message.

- **Once.** The form carries a random id that becomes part of the idempotency key, so a double
  submit sends one message.
- **Channels.** Only those the client gave this trainer. Email is available while consent stands.
  WhatsApp also needs a reply from them to this trainer in the last 24 hours.
- **Stricter than Meta.** The WhatsApp window belongs to the shared business number. Judging it by
  `Channel.lastInboundAt` would tell one trainer that their client had just written to someone
  else, so the inbox uses this conversation's own replies.
- **WhatsApp** messages start with the business name, because every trainer shares the number.
- **Limit:** 200 messages per trainer per day, 3500 characters each.
- The unsubscribe link in a sent email is removed from the conversation view: it is the client's.

## Telling the trainer

After the webhook has answered Meta, the trainer is emailed a link to the conversation.

- The email names nobody and quotes nothing.
- One email per conversation until it is read. A conversation left unread is mentioned again after
  24 hours if the client writes again.
- `ClientProfile.notifiedAt` is claimed with a conditional update, so concurrent webhooks send one
  email. A failed send gives the claim back.
- The inbox page has a switch to turn these off.
- A trainer who turns on [notifications](push.md) for a device also gets a push.

## Files

`GET /api/replies/:id/media` serves a client's file to the trainer of that conversation and nobody
else, with a sandboxing `Content-Security-Policy` and `Cache-Control: private, no-store`. Images
show inline; everything else downloads.

## Limitations

- A reply that fails for a passing reason waits in the queue for the next
  [dispatcher](dispatch.md) run. It expires after 12 hours.
- A process that stops between storing a reply and sending the notification loses that email.
- The last 100 entries are shown, with no paging, and the page does not update live.
- Replies by email from a client are not captured.
- For a plan sent outside the window, the conversation shows the full text, not the shorter
  template the client received.
