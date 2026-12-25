/** Per-trainer ceilings, far above real use, so one account cannot fill the database. */
export const LIBRARY_LIMITS = {
  exercises: 500,
  foods: 500,
  templates: 100,
  templateItems: 50,
  /** YouTube lookups per hour. */
  videoLookups: 100,
} as const;
