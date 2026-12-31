/** The browser's half of web push. No server imports: this runs on the device. */

export const SUBSCRIPTIONS_URL = "/api/push/subscriptions";

export type PushState = "unsupported" | "blocked" | "off" | "on";

export type PushEnvironment = {
  registration: Pick<ServiceWorkerRegistration, "pushManager">;
  permission: () => NotificationPermission;
  requestPermission: () => Promise<NotificationPermission>;
  request: typeof fetch;
};

/** Null where the browser cannot do push, or (in development) there is no worker. */
export async function pushEnvironment(): Promise<PushEnvironment | null> {
  if (
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    return null;
  }
  const registration = await navigator.serviceWorker.ready;
  return {
    registration,
    permission: () => Notification.permission,
    requestPermission: () => Notification.requestPermission(),
    request: (input, init) => fetch(input, init),
  };
}

const keyBytes = (base64url: string) =>
  Uint8Array.from(atob(base64url.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

function sameKey(subscription: PushSubscription, key: Uint8Array): boolean {
  const current = subscription.options.applicationServerKey;
  if (!current) return true;
  const bytes = new Uint8Array(current);
  return bytes.length === key.length && bytes.every((byte, i) => byte === key[i]);
}

async function send(env: PushEnvironment, method: "POST" | "DELETE", body: unknown) {
  const response = await env.request(SUBSCRIPTIONS_URL, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`push subscription ${method} failed (${response.status})`);
}

/**
 * What to show on load. An existing subscription is saved again, so the server's list heals
 * itself. One made for an earlier server key is dead, so it is dropped.
 */
export async function syncPush(env: PushEnvironment, publicKey: string): Promise<PushState> {
  if (env.permission() === "denied") return "blocked";
  const subscription = await env.registration.pushManager.getSubscription();
  if (!subscription || env.permission() !== "granted") return "off";
  if (!sameKey(subscription, keyBytes(publicKey))) {
    await subscription.unsubscribe();
    return "off";
  }
  await send(env, "POST", subscription.toJSON());
  return "on";
}

/** Call straight from a click: browsers only ask for permission in response to one. */
export async function enablePush(env: PushEnvironment, publicKey: string): Promise<PushState> {
  const permission = await env.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "blocked" : "off";
  const subscription = await env.registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(publicKey),
  });
  await send(env, "POST", subscription.toJSON());
  return "on";
}

export async function disablePush(env: PushEnvironment): Promise<PushState> {
  const subscription = await env.registration.pushManager.getSubscription();
  if (subscription) {
    // The browser first: once unsubscribed nothing can arrive, even if the server call fails.
    await subscription.unsubscribe();
    await send(env, "DELETE", { endpoint: subscription.endpoint });
  }
  return "off";
}

const FORGET_TIMEOUT_MS = 2_000;

/** Without a registered worker there is nothing to forget, and `ready` would never resolve. */
async function registeredEnvironment(): Promise<PushEnvironment | null> {
  return (await navigator.serviceWorker?.getRegistration()) ? pushEnvironment() : null;
}

/**
 * For signing out, or signing in as someone else: this device should stop getting the previous
 * person's notifications. Never throws, and never holds things up for long.
 */
export async function forgetThisDevice(env = registeredEnvironment): Promise<void> {
  const work = (async () => {
    const found = await env();
    if (found) await disablePush(found);
  })().catch(() => {});
  await Promise.race([work, new Promise((resolve) => setTimeout(resolve, FORGET_TIMEOUT_MS))]);
}
