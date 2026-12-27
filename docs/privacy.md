# Privacy and data rights

fireup holds health data. This page says who can get it out, who can erase it and how long it
stays. It describes the software, and is not legal advice or a privacy notice.

## Consent

Consent is per client, trainer and channel, stored as an append-only history (`ConsentEvent`):
what was chosen, where, when and under which wording. Clients see it at **Privacy and data** and
can withdraw or give it there. A withdrawal stops queued messages too, because consent is checked
at the moment of sending.

Agreeing again after STOP or an unsubscribe lifts the opt-out for the trainer chosen only: the
opt-out had withdrawn every other trainer's consent one by one, and those stay withdrawn.

## Export

`GET /api/account/export` returns JSON for any signed-in role, at most five times an hour.

| Role    | Contains                                                                        |
| ------- | ------------------------------------------------------------------------------- |
| All     | Account, sign-in providers, contact channels, history of actions on the account |
| Client  | Per trainer: notes, consent, scheduled plans, messages, replies, measurements   |
| Trainer | Profile, hours, library, templates, invites, and each client relationship       |

- A client's export includes the trainer's notes about them: they are personal data about the
  client. Sessions not yet given a date are unsent work, and are left out.
- Files are listed with their download address, which works while signed in. They are not inlined,
  so **download them before deleting an account**.
- Token hashes, one-time code hashes, storage keys and provider message ids are never included.

## Deletion

Any signed-in person can delete their account by typing `DELETE`. Rows cascade from `User`; the
code adds what a cascade cannot reach.

| Deleted     | Also removed                                                                      |
| ----------- | --------------------------------------------------------------------------------- |
| A client    | Stored files, and invites and sign-in links holding their addresses               |
| A trainer   | Their library and billing link, all their clients' data, and clients left with no |
|             | other trainer (suspended ones are kept, so this does not end a suspension)        |
| Any account | Nothing from the audit log, which holds ids and machine codes only                |

Deletion is refused:

- while a subscription renews, checked with Stripe, because the card would go on being charged;
- for the only admin.

Someone who cannot sign in (a suspended account, or a client with only a WhatsApp number) asks an
admin, who can delete a non-admin account from its admin page. The audit log records it. There is
no admin export: it would hand an admin other people's health data.

## Retention

The dispatcher runs the purge once a day, in batches of 500 of each kind.

| Data                                   | Kept                        |
| -------------------------------------- | --------------------------- |
| Messages and replies, with their files | 365 days                    |
| Invites never accepted                 | 30 days after they lapse    |
| Sign-in links                          | Until they expire           |
| Audit log                              | 730 days                    |
| Everything else                        | Until the account is erased |

The numbers live in `src/lib/privacy/policy.ts`, which the privacy page reads too.

## Audit

Exports and deletions join admin and billing changes in the [audit log](admin.md#audit-log).

## Limitations

- Stripe's customer record, and the email provider's and Meta's own logs, are not erased. A real
  deployment has to do that with each of them.
- Database backups keep deleted rows until they age out.
- Deleting removes rows first, then files. If file storage fails in between, the keys are logged
  and the files are unreachable but still stored.
- A file uploaded while its owner is being deleted can be left behind in the same way.
