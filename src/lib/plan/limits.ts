/** Ceilings that stop one account from filling the database or the file store. */
export const PLAN_LIMITS = {
  plansPerClient: 50,
  sessionsPerPlan: 100,
  itemsPerSession: 50,
  filesPerSession: 5,
  /** Just under the 4.5 MB request body limit of a Vercel function. */
  fileBytes: 4 * 1024 * 1024,
  /** All of one trainer's files together. */
  trainerBytes: 200 * 1024 * 1024,
} as const;
