# Content library

What a trainer or dietitian reuses: exercises, food items and templates. Pages live under
`/trainer/library`.

| Model          | Holds                                                            |
| -------------- | ---------------------------------------------------------------- |
| `Exercise`     | Name, sets, reps or duration, notes, YouTube video               |
| `Food`         | Name, serving size, optional calories and macros per serving     |
| `Template`     | A name and an ordered list of items                              |
| `TemplateItem` | An exercise, a food item or a note, plus an optional instruction |

## Ownership

Every query carries the signed-in trainer's id, so another trainer's row is simply not found.
Template items also reference library rows through `(id, trainerId)` foreign keys: the database
refuses a template that borrows from another trainer, whatever the application does.

## Templates are live, sessions are snapshots

A template item points at the library entry, so fixing a typo or swapping a video updates every
template. A `SessionItem` is a copy: what a client was sent never changes afterwards. The plan
builder (roadmap item 7) does that copy.

An entry that a template uses cannot be deleted. The foreign key is `NO ACTION` rather than
`RESTRICT`, so deleting a trainer's account still removes everything in one statement. Postgres
also needs those two constraints `DEFERRABLE INITIALLY DEFERRED`, hand-written in the migration;
keep that if a later migration recreates them.

## YouTube links

Watch, Shorts, embed, live and `youtu.be` links are accepted. Only the 11-character video id is
stored, and every URL shown is rebuilt from it, which drops tracking parameters and look-alike
hosts.

When the video changes, the server asks YouTube's oEmbed endpoint for its title and author:

| Answer                          | What happens                       |
| ------------------------------- | ---------------------------------- |
| Title and author                | Saved and shown with the thumbnail |
| 400, 401, 403 or 404            | The link is refused                |
| Timeout, 429, 5xx, odd response | The link is saved without a title  |

The preview is a thumbnail that opens YouTube, not an embedded player, so no third-party script
runs in the app. `VIDEO_LOOKUP=simulate` replaces the lookup for offline runs and tests.

## Limits

Per trainer: 500 exercises, 500 food items, 100 templates, 50 items per template and 100 video
lookups an hour (`src/lib/library/limits.ts`). The row counts are checked before inserting, not
locked, so simultaneous requests can overshoot slightly; they exist to stop abuse, not to bill.
