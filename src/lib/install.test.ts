import { describe, expect, it, vi } from "vitest";

import {
  captureInstallPrompt,
  installPrompt,
  isIos,
  isStandalone,
  onInstallPromptChange,
  showInstallPrompt,
} from "./install";

const offer = () =>
  Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
    prompt: vi.fn(async () => {}),
    userChoice: Promise.resolve({ outcome: "accepted" as const }),
  });

describe("the install prompt", () => {
  it("is held back until asked for, and used once", async () => {
    const target = new EventTarget();
    const changed = vi.fn();
    captureInstallPrompt(target);
    const stop = onInstallPromptChange(changed);
    const event = offer();

    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(installPrompt()).toBe(event);

    await showInstallPrompt();
    await showInstallPrompt();

    expect(event.prompt).toHaveBeenCalledOnce();
    expect(installPrompt()).toBeNull();
    expect(changed).toHaveBeenCalledTimes(2);
    stop();
  });

  it("is withdrawn once the app is installed", () => {
    const target = new EventTarget();
    captureInstallPrompt(target);
    target.dispatchEvent(offer());

    target.dispatchEvent(new Event("appinstalled"));

    expect(installPrompt()).toBeNull();
  });
});

describe("device detection", () => {
  const nav = (userAgent: string, maxTouchPoints = 0) =>
    ({ userAgent, maxTouchPoints }) as Navigator;

  it.each([
    ["an iPhone", nav("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", 5), true],
    ["an iPad posing as a Mac", nav("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5), true],
    ["a Mac", nav("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"), false],
    ["Android", nav("Mozilla/5.0 (Linux; Android 14; Pixel 7)", 5), false],
  ])("knows %s", (_label, navigator, ios) => {
    expect(isIos(navigator)).toBe(ios);
  });

  const view = (matches: boolean, standalone?: boolean) =>
    ({ matchMedia: () => ({ matches }), navigator: { standalone } }) as unknown as Window;

  it("recognises an installed app either way", () => {
    expect(isStandalone(view(true))).toBe(true);
    expect(isStandalone(view(false, true))).toBe(true);
    expect(isStandalone(view(false))).toBe(false);
  });
});
