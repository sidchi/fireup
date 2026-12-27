# Adherence and progress

`/client/progress` is the client's view; `/trainer/clients/[id]/progress` is the trainer's
dashboard for one client. Both show how many planned sessions were done and a log of body
measurements. Nothing here is scored or judged: a change in weight is shown, not rated.

## Adherence

Computed on each request from the dates themselves (`Occurrence`), so there is no counter to
drift when a client ticks something late.

| Rule      | Detail                                                                                |
| --------- | ------------------------------------------------------------------------------------- |
| Due       | A date on an earlier day, or one done today. An open session today is not missed yet. |
| Left out  | Skipped dates, later dates, drafts.                                                   |
| Days      | Midnight to midnight in the client's time zone, also on the trainer's screen.         |
| Streak    | Planned days in a row with every session done. Days with nothing planned are rest.    |
| Today     | Adds to the streak once all of it is done; until then it neither adds nor breaks.     |
| Look-back | 365 days, which also caps the longest streak reported.                                |

The rules are a pure function (`src/lib/progress/adherence.ts`) over `{ date, done }`.

Consequences worth knowing:

- Ticking a session [up to 7 days late](client.md#marking-done) repairs a streak.
- Deleting a plan deletes its dates, and with them their share of the history.
- A trainer sees adherence to **their own** plans. A client with two trainers sees both
  together.

## Measurements

Weight (kg), waist, hips and chest (cm) and body fat (%), one value per metric per day, stored
as integers in tenths. Metric units only for now.

A measurement belongs to the `ClientProfile`, the relationship with one trainer, not to the
person. A client's dietitian therefore never sees what was logged with their trainer; the
price is that a client with both logs it twice if both should see it.

|                      | Client   | Trainer                     |
| -------------------- | -------- | --------------------------- |
| Add                  | Yes      | Yes                         |
| Replace the same day | Anyone's | Only what a trainer entered |
| Delete               | Anyone's | Only what a trainer entered |

The data is about the client, so their word wins. A trainer's save that would overwrite a
client's value changes nothing at all, including the other fields in the same form. Dates may
be backdated by up to a year and never lie in the client's future.

Measurements are removed with the relationship or the account. Export comes with the data
rights work (roadmap item 19).
