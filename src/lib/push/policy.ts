/** Limits for web push, in one place so that docs and tests can point at them. */

/** Devices remembered per account. The least recently seen is dropped to make room. */
export const MAX_DEVICES = 10;
/** Saves allowed per account per hour. A page load on a subscribed device is one. */
export const SUBSCRIBE_LIMIT = { limit: 60, windowMs: 60 * 60 * 1000 };
/** A conversation left unread is pushed again, but not sooner than this. */
export const REPUSH_MS = 15 * 60 * 1000;
/** A push service that has not answered by now is given up on. */
export const SEND_TIMEOUT_MS = 5_000;
/** How long a push service may hold a notification for a device that is off. */
export const TTL_SECONDS = 6 * 60 * 60;
