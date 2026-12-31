// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { captureInstallPrompt } from "@/lib/install";

import { InstallPrompt } from "./install-prompt";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const region = () => screen.queryByRole("region", { name: "Install the app" });

describe("InstallPrompt", () => {
  it("says nothing where there is no way to install", () => {
    render(<InstallPrompt />);

    expect(region()).toBeNull();
  });

  it("explains the steps on an iPhone, and stays away once dismissed", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone)");
    const first = render(<InstallPrompt />);
    expect(region()?.textContent).toContain("Add to Home Screen");

    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(region()).toBeNull();
    first.unmount();

    render(<InstallPrompt />);
    expect(region()).toBeNull();
  });

  it("offers a button when the browser offers to install", async () => {
    captureInstallPrompt(window);
    const prompt = vi.fn(async () => {});
    render(<InstallPrompt />);

    act(() => {
      window.dispatchEvent(
        Object.assign(new Event("beforeinstallprompt"), {
          prompt,
          userChoice: Promise.resolve({ outcome: "accepted" }),
        }),
      );
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Install" }));
    });

    expect(prompt).toHaveBeenCalledOnce();
    expect(region()).toBeNull();
  });
});
