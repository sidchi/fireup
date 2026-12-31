# Dispatcher

`GET /api/cron/dispatch` is what makes plans go out on time. Each run, in order:

1. **Queue** every date that has come due, on each channel the client agreed to.
2. **Send** what is due on the [queue](messaging.md), including retries.
3. **Notify** the devices of clients whose session has come due ([web push](push.md)).
4. **Extend** weekly schedules to eight weeks ahead (at most once an hour).
5. **Purge** what has outlived its [retention period](privacy.md#retention) (at most once a day).
6. **Download** files clients sent that could not be fetched when they arrived.

A phase that throws does not stop the others; the run then answers 500.

```mermaid
flowchart LR
  C[Cron] -->|Bearer CRON_SECRET| R[/api/cron/dispatch/]
  R --> D{due date + channel}
  D -->|one transaction| Q[(MessageUsage + Dispatch)]
  Q --> M[(Message queue)]
  M --> P[Email / WhatsApp]
```

## Scheduling it

Set `CRON_SECRET`. Without it the route answers 503 and does nothing.

`vercel.json` runs the route **once a day**, because Vercel's Hobby plan refuses to deploy a more
frequent cron. A daily run is not enough to send plans on time. Do one of these:

- **Pro plan:** change the schedule in `vercel.json` to `*/5 * * * *`.
- **Hobby plan:** have any scheduler call the route every five minutes:

  ```bash
  curl -fsS -H "Authorization: Bearer $CRON_SECRET" "$APP_URL/api/cron/dispatch"
  ```

## Once, under concurrency

Runs may overlap, and no run holds a lock.

| Risk                             | Guard                                                              |
| -------------------------------- | ------------------------------------------------------------------ |
| Two runs charge the same date    | `Dispatch` is unique per date and channel, written with the charge |
| Two runs queue the same date     | Idempotency key `occurrence:<id>:<channel>`                        |
| Two runs send the same message   | The worker's conditional claim                                     |
| A run dies after charging        | `queuedAt` stays empty; the next run queues without charging again |
| Two runs take the last allowance | The check and the increment are a single conditional update        |

A date is queued when it starts, never before. Skip and move are only offered for dates still to
come, so a trainer cannot change a date whose message is already queued.

A date more than **6 hours** late is not sent: a missed run or two loses nothing, but yesterday's
workout stays unsent.

## Quotas

Each trainer has `monthlyMessageQuota` (default 500, set by an [admin](admin.md#tiers-and-quotas))
plan messages per calendar month, UTC. An
email costs 1. WhatsApp costs 1 plus 1 per attached file, and a plan is charged whole or not at
all. Clients who have not consented or have opted out cost nothing. The count is shown on the
trainer's home page. Replies typed in the inbox have their own [daily limit](inbox.md). A [Pro subscription](billing.md)
raises the quota. A date held back by it is not charged, so it is still sent if the trainer
upgrades within six hours of its time.

## Observability

Every run returns, and logs as one JSON line, its `runId`, duration, counts for each phase,
`maxLagMs` (how late the latest-served date was), `waiting` (messages left on the queue),
`truncated` (time ran out; the next run carries on) and the phases that failed. It holds no names,
addresses or content.

## Limitations

- A client who agreed to both email and WhatsApp gets both. There is no preference yet.
- The charge is made when a message is queued, so one that then fails still counts.
- A claim whose run died, and that is not finished within the 6 hours, stays charged.
- Dates are processed one at a time within a 25 second budget. A very large backlog is spread
  over several runs.
