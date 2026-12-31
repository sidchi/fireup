import { createECDH, randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import { fakeSubscription } from "@/test/push";

import { isPushEndpoint, parseSubscription } from "./subscription";

describe("isPushEndpoint", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/abc",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
  ])("accepts %s", (url) => {
    expect(isPushEndpoint(url)).toBe(true);
  });

  it.each([
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://localhost/push",
    "https://169.254.169.254/latest/meta-data",
    "https://fcm.googleapis.com.attacker.test/x",
    "https://attacker.test/fcm.googleapis.com",
    "https://evilnotify.windows.com/x",
    "https://fcm.googleapis.com:8443/x",
    "https://user:pass@fcm.googleapis.com/x",
    `https://fcm.googleapis.com/${"a".repeat(1000)}`,
    "not a url",
  ])("refuses %s", (url) => {
    expect(isPushEndpoint(url)).toBe(false);
  });
});

describe("parseSubscription", () => {
  const valid = fakeSubscription();

  it("takes the shape a browser produces", () => {
    const json = {
      ...valid,
      expirationTime: null,
      keys: { p256dh: valid.p256dh, auth: valid.auth },
    };

    expect(parseSubscription(json)).toEqual(valid);
  });

  const compressed = createECDH("prime256v1").generateKeys("base64url", "compressed");

  it.each([
    ["nothing", null],
    ["no keys", { endpoint: valid.endpoint }],
    ["a foreign endpoint", { endpoint: "https://attacker.test/x", keys: valid }],
    ["a compressed key", { endpoint: valid.endpoint, keys: { ...valid, p256dh: compressed } }],
    [
      "a short secret",
      { endpoint: valid.endpoint, keys: { ...valid, auth: randomBytes(8).toString("base64url") } },
    ],
    ["padded base64", { endpoint: valid.endpoint, keys: { ...valid, auth: `${valid.auth}==` } }],
  ])("refuses %s", (_label, input) => {
    expect(parseSubscription(input)).toBeNull();
  });
});
