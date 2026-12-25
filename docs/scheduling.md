# Scheduling

A session holds the content; a schedule says when it happens. Set it on the session page
(`/trainer/sessions/[id]`), and see a week at a time at `/trainer/calendar`.

```mermaid
flowchart LR
  R[Schedule: rule in the client's zone] -->|upcomingSlots| O[(Occurrence: UTC instants)]
  T[Skip, restore, move] --> O
  O --> C[Week calendar in the trainer's zone]
```

- **Once** or **weekly**: chosen weekdays, every 1 to 4 weeks, with an optional last date.
- Weekly dates are written **8 weeks** ahead. Opening the calendar or a session moves the window
  on; the dispatcher (roadmap item 14) will do it on a timer.
- One schedule per session. A client who trains on two different programmes has two sessions.

## Time zones and daylight saving

A rule is stored as a local date and time with the client's IANA zone, so "07:00" stays 07:00 when
their clocks change. Each occurrence is stored as a UTC instant (`src/lib/schedule/local-time.ts`).

| Case                                        | Result                                              |
| ------------------------------------------- | --------------------------------------------------- |
| Time happens twice (clocks go back)         | The first one                                       |
| Time does not happen (clocks go forward)    | Moved forward by the jump: 02:30 becomes 03:30      |
| Trainer and client change on different days | The calendar shows the trainer the shifted time     |
| Client changes zone later                   | The schedule keeps its zone until it is saved again |

## What a change does

| Action          | Past dates | Skipped dates still to come | Moved dates still to come | Other dates to come |
| --------------- | ---------- | --------------------------- | ------------------------- | ------------------- |
| Save a schedule | Kept       | Kept                        | Replaced                  | Replaced            |
| Stop a schedule | Kept       | Removed                     | Removed                   | Removed             |

An occurrence remembers the date its rule produced it for (`slotDate`), unique per session. Moving
it changes only `startsAt`, so the rule does not produce that date a second time, and writing the
window again is safe to repeat. A top-up also checks the schedule's `revision`, so one that read an
older rule writes nothing.

## Limitations

- A session cannot happen twice on one day.
- Dates are not checked against business hours or other sessions.
- Nothing marks a date completed yet (items 15 and 16).
- Times migrated from before this change keep their one date, with no rule.
