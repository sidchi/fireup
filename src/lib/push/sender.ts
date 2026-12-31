/** The provider behind push: the real push services, or a local outbox. */
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import webpush from "web-push";

import { DEFAULT_OUTBOX_DIR } from "@/lib/mail/create";

import { SEND_TIMEOUT_MS, TTL_SECONDS } from "./policy";
import { type DeviceSubscription, isPushEndpoint } from "./subscription";

/** Shown on a lock screen, so it must never name anyone or say anything about their health. */
export type Notification = {
  title: string;
  body: string;
  /** A path on this site, opened when the notification is tapped. */
  url: string;
  /** A later notification with the same tag replaces this one. */
  tag: string;
};

/** "gone" means the subscription no longer exists and should be forgotten. */
export type PushResult = "sent" | "gone";

export type PushSender = {
  /** Throws if the push service did not accept the notification. */
  send(device: DeviceSubscription, notification: Notification): Promise<PushResult>;
};

export type VapidKeys = { publicKey: string; privateKey: string; subject: string };

/** Encrypts for the device (RFC 8291) and signs for the push service (VAPID, RFC 8292). */
export function createWebPushSender(
  vapidDetails: VapidKeys,
  request: typeof fetch = fetch,
): PushSender {
  return {
    async send({ endpoint, p256dh, auth }, notification) {
      // Checked again here, in case a row reached the database some other way.
      if (!isPushEndpoint(endpoint)) return "gone";
      const { method, headers, body } = webpush.generateRequestDetails(
        { endpoint, keys: { p256dh, auth } },
        JSON.stringify(notification),
        { vapidDetails, TTL: TTL_SECONDS },
      );
      const response = await request(endpoint, {
        method,
        headers: Object.fromEntries(
          Object.entries(headers).map(([name, value]) => [name, String(value)]),
        ),
        body: body && new Uint8Array(body),
        // A redirect could lead anywhere, past the check on the host.
        redirect: "error",
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
      if (response.status === 404 || response.status === 410) return "gone";
      if (!response.ok) throw new Error(`push service answered ${response.status}`);
      return "sent";
    },
  };
}

/** Each notification becomes a JSON file in `dir`. Nothing leaves the machine. */
export function createOutboxSender(dir: string): PushSender {
  return {
    async send({ endpoint }, notification) {
      await mkdir(dir, { recursive: true });
      const file = path.join(dir, `${Date.now()}-${randomUUID()}.json`);
      await writeFile(file, JSON.stringify({ to: endpoint, push: notification }, null, 2), {
        mode: 0o600,
      });
      return "sent";
    },
  };
}

/** A public key with no private half: enough for a browser to subscribe during development. */
export const SIMULATOR_PUBLIC_KEY =
  "BKqH3w1AHIfb4BMzmqKHM0HEan03uAaLoLghVT4QpnAhjWPTCXhT52DgXTxk3SAtWEhjJG5n4Mf3ezvv-CaFiFg";

export type Push = { sender: PushSender; publicKey: string };

/**
 * Picks the provider from the environment. Null means push is not offered: a deployment without
 * keys must not invite people to turn on notifications that will never arrive.
 */
export function createPush(env: Record<string, string | undefined>): Push | null {
  const {
    VAPID_PUBLIC_KEY: publicKey,
    VAPID_PRIVATE_KEY: privateKey,
    VAPID_SUBJECT: subject,
    EMAIL_OUTBOX_DIR: dir,
  } = env;
  if (publicKey && privateKey && subject) {
    return { sender: createWebPushSender({ publicKey, privateKey, subject }), publicKey };
  }
  if (!env.VERCEL && (dir || env.NODE_ENV !== "production")) {
    return {
      sender: createOutboxSender(dir || DEFAULT_OUTBOX_DIR),
      publicKey: SIMULATOR_PUBLIC_KEY,
    };
  }
  return null;
}
