/**
 * How long things are kept. The retention purge and the privacy page both read these, so what
 * people are told is what happens. See docs/privacy.md.
 */
export const RETENTION_DAYS = {
  /** An invite that was never accepted, counted from when it expired or was revoked. */
  unusedInvites: 30,
  /** Messages sent to clients and what they wrote back, files included. */
  conversations: 365,
  /** The audit log. */
  auditEvents: 730,
} as const;

/** Rows of each kind removed per purge, to stay inside a function's time limit. */
export const PURGE_BATCH = 500;

export const EXPORT_LIMIT = { limit: 5, windowMs: 60 * 60 * 1000 } as const;

/** What someone types to delete an account. */
export const DELETE_CONFIRMATION = "DELETE";

/** The actor recorded for deletions that the retention policy makes. */
export const RETENTION_ACTOR = "retention";
