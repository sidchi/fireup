import { describe, expect, it, vi } from "vitest";

import { fakePushEnvironment, PUBLIC_KEY } from "@/test/push-browser";

import { disablePush, enablePush, forgetThisDevice, syncPush } from "./browser";

describe("push in the browser", () => {
  it("asks permission, subscribes and tells the server", async () => {
    const t = fakePushEnvironment();

    expect(await enablePush(t.env, PUBLIC_KEY)).toBe("on");

    expect(t.calls).toEqual([["POST", expect.objectContaining({ endpoint: t.endpoint })]]);
  });

  it.each([
    ["denied", "blocked"],
    ["default", "off"],
  ] as const)("subscribes nothing when permission is %s", async (answer, state) => {
    const t = fakePushEnvironment({ answer });

    expect(await enablePush(t.env, PUBLIC_KEY)).toBe(state);

    expect(t.subscribed()).toBe(false);
    expect(t.calls).toEqual([]);
  });

  it("reports failure if the server does not take the subscription", async () => {
    const t = fakePushEnvironment({ status: 500 });

    await expect(enablePush(t.env, PUBLIC_KEY)).rejects.toThrow("500");
  });

  it("saves an existing subscription again on load", async () => {
    const t = fakePushEnvironment({ permission: "granted", existingKey: PUBLIC_KEY });

    expect(await syncPush(t.env, PUBLIC_KEY)).toBe("on");
    expect(t.calls.map(([method]) => method)).toEqual(["POST"]);
  });

  it("drops a subscription made for another server key", async () => {
    const other = Buffer.from(new Uint8Array(65).fill(4)).toString("base64url");
    const t = fakePushEnvironment({ permission: "granted", existingKey: other });

    expect(await syncPush(t.env, PUBLIC_KEY)).toBe("off");
    expect(t.subscribed()).toBe(false);
    expect(t.calls).toEqual([]);
  });

  it("unsubscribes the browser and tells the server", async () => {
    const t = fakePushEnvironment({ permission: "granted", existingKey: PUBLIC_KEY });

    expect(await disablePush(t.env)).toBe("off");

    expect(t.subscribed()).toBe(false);
    expect(t.calls).toEqual([["DELETE", { endpoint: t.endpoint }]]);
  });

  it("forgets the device on sign-out without ever failing", async () => {
    const t = fakePushEnvironment({ permission: "granted", existingKey: PUBLIC_KEY, status: 401 });

    await forgetThisDevice(async () => t.env);

    expect(t.subscribed()).toBe(false);
  });

  it("does not wait for ever for a worker that never comes", async () => {
    vi.useFakeTimers();
    const done = forgetThisDevice(() => new Promise(() => {}));

    await vi.advanceTimersByTimeAsync(2_000);

    await expect(done).resolves.toBeUndefined();
    vi.useRealTimers();
  });
});
