# Trainer onboarding

Anyone who signs up is a trainer (clients arrive by invite). Until they have a `TrainerProfile`,
`/trainer` sends them to `/trainer/onboarding`; afterwards `/trainer/settings` edits it. Both pages
use one form and one server action.

| Field          | Stored on        | Rule                                                |
| -------------- | ---------------- | --------------------------------------------------- |
| Name           | `User`           | Required, 80 characters                             |
| Business name  | `TrainerProfile` | Required, 80 characters                             |
| Specialty      | `TrainerProfile` | Trainer or dietitian                                |
| Time zone      | `User`           | A named IANA zone; offsets are refused              |
| Tagline        | `TrainerProfile` | Optional, 120 characters                            |
| Brand colour   | `TrainerProfile` | `#rrggbb` with at least 4.5:1 contrast on white     |
| Business hours | `BusinessHours`  | Up to two non-overlapping intervals on each weekday |

## Time and hours

Hours are wall-clock minutes after midnight in the trainer's zone, not instants, so "09:00" is still
09:00 after the clocks change. Scheduling (roadmap item 8) turns them into instants per date, and is
where a time that a spring-forward skips has to be handled. An interval cannot cross midnight; a
closing time of 00:00 means the end of the day.

The new-trainer form preselects the browser's zone. ICU still reports some zones by old names
(`Asia/Calcutta`), so the picker shows the current ones.

## Trust boundaries

- The action calls `requireRole` itself: a server action can be invoked without loading its page.
  Next.js rejects cross-origin action requests.
- The user id comes from the session, never from the form. The write goes through
  `role: "TRAINER"` in one transaction, so it either stores everything or nothing.
- The database also checks weekday and interval ranges.

## Not yet

Logo upload arrives with file storage (item 7). Hours are informational until scheduling uses them.
