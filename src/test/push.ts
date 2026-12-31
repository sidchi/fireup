import { createECDH, randomBytes, randomUUID } from "node:crypto";

import type { Notification, PushSender } from "@/lib/push/sender";
import type { DeviceSubscription } from "@/lib/push/subscription";

/** A subscription like a browser's, with real keys so that payloads can be encrypted to it. */
export function fakeSubscription(): DeviceSubscription {
  const ecdh = createECDH("prime256v1");
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/test-${randomUUID()}`,
    p256dh: ecdh.generateKeys("base64url"),
    auth: randomBytes(16).toString("base64url"),
  };
}

/** Records instead of sending. */
export function createMemorySender() {
  const sent: { endpoint: string; notification: Notification }[] = [];
  const sender: PushSender = {
    async send({ endpoint }, notification) {
      sent.push({ endpoint, notification });
      return "sent";
    },
  };
  return { sender, sent };
}
