/**
 * WhatsApp's customer service window: a business may send free-form messages for 24 hours after
 * the person last wrote to it. Outside that window only approved templates are allowed.
 */
export const WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * The window is treated as closing early, so a message sent near the edge does not reach Meta
 * after it has shut. A template sent inside the window is always allowed; the reverse is not.
 */
export const WINDOW_MARGIN_MS = 5 * 60 * 1000;

export function isWindowOpen(lastInboundAt: Date | null, now: Date): boolean {
  if (!lastInboundAt) return false;
  return now.getTime() - lastInboundAt.getTime() < WINDOW_MS - WINDOW_MARGIN_MS;
}
