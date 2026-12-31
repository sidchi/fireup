/**
 * Checks what a browser says about its push subscription.
 *
 * The endpoint is a URL chosen by the client that this server will later POST to, which makes it
 * a server-side request forgery risk. So it must be HTTPS on a known push service: not merely
 * "not a private address", which DNS rebinding and redirects can get around.
 */

export type DeviceSubscription = { endpoint: string; p256dh: string; auth: string };

/** Exact hosts, and domains whose subdomains are accepted. */
const PUSH_HOSTS = ["fcm.googleapis.com"]; // Chrome
const PUSH_DOMAINS = [
  ".push.services.mozilla.com", // Firefox
  ".push.apple.com", // Safari
  ".notify.windows.com", // Edge
];
const MAX_ENDPOINT_CHARS = 1000;

export function isPushEndpoint(value: string): boolean {
  if (value.length > MAX_ENDPOINT_CHARS || !URL.canParse(value)) return false;
  const { protocol, hostname, port, username, password } = new URL(value);
  if (protocol !== "https:" || port || username || password) return false;
  return PUSH_HOSTS.includes(hostname) || PUSH_DOMAINS.some((domain) => hostname.endsWith(domain));
}

const BASE64URL = /^[A-Za-z0-9_-]+$/;

function decoded(value: unknown, bytes: number): Buffer | null {
  if (typeof value !== "string" || value.length > 200 || !BASE64URL.test(value)) return null;
  const buffer = Buffer.from(value, "base64url");
  return buffer.length === bytes ? buffer : null;
}

/** Takes the JSON of a `PushSubscription`. Null if any part of it is not acceptable. */
export function parseSubscription(input: unknown): DeviceSubscription | null {
  if (typeof input !== "object" || input === null) return null;
  const { endpoint, keys } = input as { endpoint?: unknown; keys?: unknown };
  if (typeof endpoint !== "string" || !isPushEndpoint(endpoint)) return null;
  if (typeof keys !== "object" || keys === null) return null;
  const { p256dh, auth } = keys as { p256dh?: unknown; auth?: unknown };
  // An uncompressed P-256 point (0x04, x, y) and a 16-byte secret, as RFC 8291 defines them.
  const point = decoded(p256dh, 65);
  if (point?.[0] !== 4 || !decoded(auth, 16)) return null;
  return { endpoint, p256dh: p256dh as string, auth: auth as string };
}
