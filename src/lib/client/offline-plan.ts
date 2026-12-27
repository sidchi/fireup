/**
 * Today's plan, kept on the device so it can be read without a connection.
 *
 * This is health data on a phone, so it is as small and short-lived as it can be: today only,
 * text and links but no files, dropped at the client's midnight, and cleared on sign-out and
 * whenever the sign-in page is opened. The service worker never stores it (see docs/client.md).
 *
 * Runs in the browser: import nothing from the server here.
 */

export const STORAGE_KEY = "fireup:today";

export type OfflinePlan = {
  version: 1;
  /** ISO instant after which the copy is no longer "today". */
  validUntil: string;
  /** E.g. "Monday 5 January". */
  dateLabel: string;
  sessions: {
    title: string;
    trainer: string;
    /** "07:30", in the client's zone. */
    time: string;
    done: boolean;
    items: { title: string; details: string | null; videoUrl: string | null }[];
  }[];
};

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** `localStorage`, or null where reading it throws (blocked cookies, some private modes). */
export function deviceStore(): Store | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function clearOfflinePlan(store: Store | null = deviceStore()): void {
  try {
    store?.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to do: if it cannot be removed, it could not have been written either.
  }
}

export function saveOfflinePlan(plan: OfflinePlan, store: Store | null = deviceStore()): void {
  // A day with nothing on it must still replace an earlier copy.
  if (plan.sessions.length === 0) return clearOfflinePlan(store);
  try {
    store?.setItem(STORAGE_KEY, JSON.stringify(plan));
  } catch {
    // A full or blocked store only costs the offline copy. Do not leave an older one behind.
    clearOfflinePlan(store);
  }
}

/** The saved plan, or null. Anything expired or unreadable is deleted on the way. */
export function readOfflinePlan(
  now: Date = new Date(),
  store: Store | null = deviceStore(),
): OfflinePlan | null {
  try {
    const raw = store?.getItem(STORAGE_KEY);
    if (!raw) return null;
    const plan = JSON.parse(raw) as OfflinePlan;
    if (
      plan?.version === 1 &&
      Array.isArray(plan.sessions) &&
      plan.sessions.every((session) => Array.isArray(session.items)) &&
      new Date(plan.validUntil) > now
    ) {
      return plan;
    }
  } catch {
    // Fall through to removing it.
  }
  clearOfflinePlan(store);
  return null;
}
