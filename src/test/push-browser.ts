/** A stand-in for the browser's push manager and the server it reports to. */
import { type PushEnvironment } from "@/lib/push/browser";
import { SIMULATOR_PUBLIC_KEY } from "@/lib/push/sender";

export const PUBLIC_KEY = SIMULATOR_PUBLIC_KEY;

export function fakePushEnvironment({
  permission = "default",
  answer = "granted",
  existingKey,
  status = 204,
}: {
  permission?: NotificationPermission;
  /** What the person says when asked. */
  answer?: NotificationPermission;
  /** Set to start out subscribed, with this server key. */
  existingKey?: string;
  status?: number;
} = {}) {
  const endpoint = "https://fcm.googleapis.com/fcm/send/fake";
  let current = permission;
  let subscription: PushSubscription | null = null;
  const calls: [string, unknown][] = [];

  const create = (key: Uint8Array) =>
    ({
      endpoint,
      options: { applicationServerKey: new Uint8Array(key).buffer },
      toJSON: () => ({ endpoint, keys: { p256dh: "key", auth: "secret" } }),
      unsubscribe: async () => {
        subscription = null;
        return true;
      },
    }) as unknown as PushSubscription;
  if (existingKey) subscription = create(Buffer.from(existingKey, "base64url"));

  const env: PushEnvironment = {
    registration: {
      pushManager: {
        getSubscription: async () => subscription,
        subscribe: async (options: PushSubscriptionOptionsInit) =>
          (subscription = create(options.applicationServerKey as Uint8Array)),
      } as unknown as PushManager,
    },
    permission: () => current,
    requestPermission: async () => (current = answer),
    request: async (_input, init) => {
      calls.push([init!.method!, JSON.parse(init!.body as string)]);
      return new Response(null, { status });
    },
  };

  return { env, endpoint, calls, subscribed: () => subscription !== null };
}
