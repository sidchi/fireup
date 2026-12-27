# Client invites

A trainer invites a client by email address, WhatsApp number or both. The client proves they
control each address they give, agrees per channel to receive their plans, and becomes that
trainer's client. No password is involved.

```mermaid
sequenceDiagram
  participant T as Trainer
  participant App
  participant C as Client
  T->>App: name, email and/or number
  App-->>T: single-use link (shown once)
  App->>C: invite email
  T->>C: or the link, from the trainer's own WhatsApp
  C->>App: open link, enter details, tick consent
  App->>C: a 6-digit code to each address
  C->>App: codes
  App->>App: create client, channels and consent in one transaction
```

## The link

- 256 random bits. Only its SHA-256 is stored, so the trainer sees it once and a leaked database
  holds no usable links.
- Valid for 7 days, once. The trainer can revoke it until it is accepted.
- **It is not enough on its own.** The client has to verify the email address or number the invite
  was made for, so a forwarded or leaked link cannot enrol somebody else.
- The invite pages send `Referrer-Policy: no-referrer`. The token is part of the path, so it does
  appear in hosting access logs.

## Why WhatsApp invites are sent by the trainer

Before someone accepts there is no consent, so the platform does not message them on WhatsApp.
The trainer gets a `wa.me` click-to-chat link with the text filled in and sends it themselves.
One-time codes are different: the person asks for them. They go through `WhatsAppCodeSender`,
which sends an [authentication template](whatsapp.md#templates) when the Cloud API is configured
and writes to `.outbox/` in development. A deployment without the Cloud API can verify email only.

## Codes and limits

| What                        | Limit        |
| --------------------------- | ------------ |
| Code lifetime               | 10 minutes   |
| Guesses per code            | 5            |
| Codes per address           | 3 per 15 min |
| Codes per invite            | 10 per day   |
| Invites created per trainer | 30 per day   |

Codes are stored as an HMAC keyed with `NEXTAUTH_SECRET`, because a plain hash of six digits can
be reversed instantly. A guess is counted in the same statement that checks the limit, so parallel
requests cannot get extra ones. Every submission of details starts a new _claim_ with its own id,
and codes only complete the claim they were sent for. That stops a second person holding the link
from slipping their address into someone else's attempt.

## Existing accounts

A client may already use fireup with another professional. Verified addresses lead to that account
and add a second, separate `ClientProfile`. The acceptance is refused when:

- the addresses belong to two accounts, or to a trainer or admin; or
- an address would be added or replaced without proving every address the account already has.
  Phone numbers get reassigned; holding someone's old number must not let a stranger attach their
  email address and sign in.

This is only reported after the codes check out, so the form cannot be used to discover who has an
account.

## Consent

One unticked box per channel; at least one must be ticked. Each tick appends a `ConsentEvent` with
the wording's version (`src/lib/invite/policy.ts`). An address given without a tick is verified but
never sent to. An earlier STOP stays in force: accepting an invite does not undo it.

A trainer sees only the addresses a client consented (or later withdrew consent) for with them.

## Known limits

- A client with only a WhatsApp number cannot sign in to the web app yet; that belongs with the
  client view (item 15).
- Someone holding a link can use up the code allowance of an address for 15 minutes.
- Invites keep the addresses they were made for. Retention is part of item 19.
- Someone who opted out with STOP has no way back in until opt-in handling exists (item 12).
