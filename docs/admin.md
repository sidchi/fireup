# Administration

`/admin` is for running the service: accounts, plans and quotas, delivery health, abuse. It is
not a way into anyone's data. Admins see names, sign-in addresses, roles, counts and error codes,
never plans, messages, replies, notes, measurements or the addresses messages go to
(`views.test.ts` checks this).

| Page                | What it does                                                        |
| ------------------- | ------------------------------------------------------------------- |
| `/admin`            | Account and message counts, recent delivery problems, who to watch  |
| `/admin/users`      | Search accounts by name, sign-in address or business name, and role |
| `/admin/users/<id>` | Suspend, change tier or quota, grant or remove the admin role       |
| `/admin/audit`      | What admins have changed                                            |

## Suspension

Suspension has to take effect everywhere at once, so it is enforced at the two places every
path already goes through, not in each feature:

| Chokepoint           | Effect                                                                      |
| -------------------- | --------------------------------------------------------------------------- |
| `findCurrentUser`    | Every page, action and API treats the account as signed out on next request |
| `sendBlockReason`    | Nothing to a suspended client, or to a suspended trainer's clients,         |
|                      | is queued, sent or charged                                                  |
| Sign-in callback     | A link or Google sign-in is refused, after the address is proven            |
| Open-invite lookup   | A suspended trainer's invite links stop working                             |
| Trainer notification | No "new message" email to a suspended trainer                               |

- A message already on the queue becomes `BLOCKED` when its turn comes. Lifting the suspension
  does not revive it; dates that start afterwards are sent as usual.
- The reason is picked from a list. Free text about a person would have to be protected, exported
  and deleted like any other personal data.
- An admin cannot be suspended. Remove the role first.

## Roles

A second admin is made from an account that is neither a trainer nor a client and has proven its
address: the person signs in once, does not complete trainer onboarding, and an existing admin
grants the role. Nobody can remove their own role, so one admin normally remains. Two admins
removing each other at the same instant could leave none; `ADMIN_EMAILS` then works again.

## Tiers and quotas

Changing the tier resets the monthly quota to what it includes (Free 500, Pro 5000). The quota
can then be overridden, up to 100,000. [Billing](billing.md) changes the tier when a subscription starts or ends; each such change is in
the audit log under "Billing".

## Delivery problems

The overview lists the past week's `FAILED`, `DEAD` and `BLOCKED` messages with their machine
codes. A dead letter under **12 hours** old can be retried. Older ones are left alone, so that
yesterday's workout is not sent today, and a retry stays within the time Resend remembers the
idempotency key. If the outcome of the first send was unknown, a retry can deliver twice.

## Audit log

Every change is written in the same transaction as its `AuditEvent`, so neither exists without
the other, and a request that changes nothing records nothing. Events hold ids and machine-made
detail only, and have no foreign keys: they survive the deletion of the accounts they mention.

## Limitations

- The log is append-only by convention. Nothing in the database stops someone with write access
  from altering it.
- Viewing is not logged, only changing.
- Clients of a suspended trainer can still sign in and read what they were already given.
- Messages a suspended client sends on WhatsApp are still received and stored, so that STOP is
  always honoured.
- "Trainers to watch" is a ranking for a person to look at. Nothing is suspended automatically.
