# The client's side

`/client` is what a client sees after signing in: today's sessions, the next date after today, a
message box and the last 30 days. Streaks and measurements are on
[`/client/progress`](progress.md).

## Signing in

Clients use the same email link as trainers. Accepting an invite creates their account, so the
link finds it. **Someone who gave only a WhatsApp number cannot sign in yet**; they still get
their plans and can write back on WhatsApp.

## Whose plan, whose day

A person can be a client of more than one trainer, so the page spans their relationships and
names the trainer on each session. "Today" runs from midnight to midnight in the client's own
time zone, including the 23 and 25 hour days at a clock change. Skipped dates are not shown.

`src/lib/client/` takes the user id from the login, never from the request, and puts it in every
query.

## Marking done

A date can be ticked, or unticked, on its day and for 7 days after. It becomes `COMPLETED` with
`completedAt`, and the trainer sees "Done" on the calendar and the session page.

- Later dates cannot be ticked.
- A session ticked before its send time is **not sent**: the dispatcher only picks up
  `SCHEDULED` dates. Unticking within the dispatcher's lateness limit puts it back.
- Stopping a schedule keeps dates already ticked.

## Messages

A message written here is a `Reply` with no channel, so it appears in the trainer's inbox marked
"In the app" and sends the same "you have a message" email. No provider is involved, so it
needs no channel consent and does not open WhatsApp's 24-hour window: the trainer answers by
email, or on WhatsApp if the window is already open. A form nonce makes a double submit store
one message, and each client may send 50 a day.

## Offline

The service worker still stores no page. Instead `/client` writes a copy of **today's** plan to
`localStorage`, and the static offline page shows it when there is no connection.

| Kept                               | Not kept                              |
| ---------------------------------- | ------------------------------------- |
| Title, time, trainer, done         | Files (they need a signed-in request) |
| Items, their notes and video links | History, messages, the client's name  |

The copy is deleted at the client's midnight (when next read), on sign-out, and whenever the
sign-in page is opened. Until then, anyone holding the unlocked phone can read it without
signing in; that is the price of reading it with no network.

It is a snapshot from the last visit, and the page says so. Ticking off offline is not
supported.
