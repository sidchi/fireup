import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import webpush from "web-push";
import { describe, expect, it, vi } from "vitest";

import { fakeSubscription } from "@/test/push";

import {
  createOutboxSender,
  createPush,
  createWebPushSender,
  SIMULATOR_PUBLIC_KEY,
} from "./sender";

const keys = { ...webpush.generateVAPIDKeys(), subject: "mailto:test@example.com" };
const note = { title: "fireup", body: "Hello", url: "/client", tag: "plan" };

describe("the web push sender", () => {
  const answering = (status: number) =>
    vi.fn<typeof fetch>(async () => new Response(null, { status }));

  it("posts an encrypted, signed request that follows no redirect", async () => {
    const request = answering(201);
    const device = fakeSubscription();

    expect(await createWebPushSender(keys, request).send(device, note)).toBe("sent");

    const [url, init] = request.mock.calls[0]!;
    expect(url).toBe(device.endpoint);
    expect(init).toMatchObject({ method: "POST", redirect: "error" });
    const headers = new Headers(init!.headers);
    expect(headers.get("content-encoding")).toBe("aes128gcm");
    expect(headers.get("authorization")).toMatch(/^vapid t=.+, k=/);
    expect(headers.get("ttl")).toBe("21600");
    expect(Buffer.from(init!.body as Uint8Array).toString()).not.toContain("Hello");
  });

  it.each([404, 410])("reports a subscription answered with %i as gone", async (status) => {
    const sender = createWebPushSender(keys, answering(status));

    expect(await sender.send(fakeSubscription(), note)).toBe("gone");
  });

  it("throws when the push service refuses", async () => {
    const sender = createWebPushSender(keys, answering(500));

    await expect(sender.send(fakeSubscription(), note)).rejects.toThrow("500");
  });

  it("never calls an address that is not a push service", async () => {
    const request = answering(201);
    const device = { ...fakeSubscription(), endpoint: "https://10.0.0.1/admin" };

    expect(await createWebPushSender(keys, request).send(device, note)).toBe("gone");
    expect(request).not.toHaveBeenCalled();
  });
});

describe("createPush", () => {
  const vapid = {
    VAPID_PUBLIC_KEY: keys.publicKey,
    VAPID_PRIVATE_KEY: keys.privateKey,
    VAPID_SUBJECT: keys.subject,
  };

  it("uses the configured keys", () => {
    expect(createPush({ ...vapid, NODE_ENV: "production" })?.publicKey).toBe(keys.publicKey);
  });

  it("simulates in development", () => {
    expect(createPush({ NODE_ENV: "development" })?.publicKey).toBe(SIMULATOR_PUBLIC_KEY);
  });

  it.each([
    ["a production server", { NODE_ENV: "production" }],
    ["a deployment, whatever else is set", { VERCEL: "1", EMAIL_OUTBOX_DIR: ".outbox" }],
  ])("offers nothing on %s without keys", (_label, env) => {
    expect(createPush(env)).toBeNull();
  });

  it("writes simulated notifications to the outbox", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "fireup-push-"));
    const device = fakeSubscription();

    await createOutboxSender(dir).send(device, note);

    const [file] = await readdir(dir);
    expect(JSON.parse(await readFile(path.join(dir, file!), "utf8"))).toEqual({
      to: device.endpoint,
      push: note,
    });
    await rm(dir, { recursive: true });
  });
});
