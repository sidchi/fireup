# Messaging core

Every message to a client goes through one queue: the `Message` table. There is no broker.
`src/lib/messaging/` holds the parts.

| File           | Does                                                              |
| -------------- | ----------------------------------------------------------------- |
| `queue.ts`     | `enqueueMessage` (consent, ownership, idempotency) and requeueing |
| `worker.ts`    | `runDueMessages`: claim, send, retry, dead-letter                 |
| `provider.ts`  | The interface and error taxonomy every channel adapter implements |
| `simulator.ts` | Local providers that write JSON files                             |
| `status.ts`    | Delivery reports from provider webhooks                           |

Nothing calls the worker yet. The [email](email.md) and [WhatsApp](whatsapp.md) channels are in
place; the cron dispatcher that queues due sessions and runs the worker is roadmap item 14.

## States

```mermaid
stateDiagram-v2
  [*] --> QUEUED: enqueue
  QUEUED --> SENDING: claim
  SENDING --> SENT: accepted
  SENDING --> QUEUED: retry later
  SENDING --> FAILED: refused
  SENDING --> DEAD: out of retries, expired or unknown
  SENDING --> BLOCKED: consent withdrawn
  DEAD --> QUEUED: requeue
  SENT --> DELIVERED
  SENT --> READ
  DELIVERED --> READ
  SENT --> FAILED: bounced
```

A late success can also move a message to `SENT` from any state it reached after its worker lost
the lease.

## Sending once

Exactly-once delivery over someone else's API is not available. The queue gets close in layers.

1. **One intent, one row.** The caller supplies an idempotency key that names the intent. A repeat
   returns the existing message; the same key with different content is rejected.
2. **One worker per row.** A claim is a conditional update, and it takes a 60 second lease.
3. **Unknown outcomes are a case of their own.** A timeout, or a worker that died mid-send, leaves
   the question of whether the provider accepted the message. If the provider deduplicates by key
   (Resend does), the send is repeated. If it does not (the WhatsApp Cloud API), the message is
   dead-lettered as `outcome-unknown` for a person to decide.

The trade-off is deliberate: on WhatsApp a plan may occasionally need resending by hand, but the
queue does not send it twice on its own.

## Failures and retries

Adapters throw `ProviderError` with a kind. `transient` is retried after about 1, 4, 16 and 60
minutes, with jitter, for at most 5 attempts. `permanent` is not retried. `unknown`, and anything
an adapter failed to classify, follows the rule above.

A message expires 12 hours after it is queued. A stale workout helps nobody, and 12 hours is
inside the 24 that Resend remembers an idempotency key.

## Privacy

Consent is checked when a message is queued and again when it is sent, so a STOP in between is
honoured. `lastError` holds only short codes, never a provider's response, and the worker returns
counts that are safe to log.

## Limitations

- Messages are sent one at a time. That is plenty for the expected volume, and can become a few
  parallel workers without changing the claim.
- There are no per-trainer quotas or provider rate limits yet (items 14 and 18).
- Dead letters have no screen yet (item 17).
- An email delivery report that arrives before the send is recorded is dropped (bounces and
  complaints still apply to the address). The WhatsApp webhook does not have this gap.
- A requeued email is deduplicated by Resend only if it goes out within 24 hours of the first try.
