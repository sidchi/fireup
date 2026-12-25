import { describe, expect, it, vi } from "vitest";

import { registerServiceWorker } from "./service-worker";

const container = (register = vi.fn().mockResolvedValue({})) => ({ register });

describe("registerServiceWorker", () => {
  it("registers a versioned worker for the whole origin", async () => {
    const sw = container();

    await expect(
      registerServiceWorker({ container: sw, enabled: true, version: "a b" }),
    ).resolves.toBe(true);
    expect(sw.register).toHaveBeenCalledWith("/sw.js?v=a%20b", { scope: "/" });
  });

  it("does nothing when disabled", async () => {
    const sw = container();

    await expect(
      registerServiceWorker({ container: sw, enabled: false, version: "1" }),
    ).resolves.toBe(false);
    expect(sw.register).not.toHaveBeenCalled();
  });

  it("does nothing where service workers are unsupported", async () => {
    await expect(
      registerServiceWorker({ container: undefined, enabled: true, version: "1" }),
    ).resolves.toBe(false);
  });

  it("swallows a registration failure", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const sw = container(vi.fn().mockRejectedValue(new Error("blocked")));

    await expect(
      registerServiceWorker({ container: sw, enabled: true, version: "1" }),
    ).resolves.toBe(false);
  });
});
