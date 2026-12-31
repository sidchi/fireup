// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { fakePushEnvironment, PUBLIC_KEY } from "@/test/push-browser";

import { PushSettings } from "./push-settings";

afterEach(cleanup);

function show(options?: Parameters<typeof fakePushEnvironment>[0]) {
  const t = fakePushEnvironment(options);
  const environment = async () => t.env;
  render(<PushSettings publicKey={PUBLIC_KEY} about="a client writes" environment={environment} />);
  return t;
}

const button = (name: RegExp) => screen.findByRole("button", { name });

describe("PushSettings", () => {
  it("turns notifications on and off", async () => {
    const t = show();

    fireEvent.click(await button(/turn on/i));
    fireEvent.click(await button(/turn off/i));

    await button(/turn on/i);
    expect(t.calls.map(([method]) => method)).toEqual(["POST", "DELETE"]);
  });

  it("explains a block instead of offering a button that cannot work", async () => {
    show({ permission: "denied" });

    expect(await screen.findByText(/Blocked/)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says when turning on did not work", async () => {
    show({ status: 500 });

    fireEvent.click(await button(/turn on/i));

    expect((await screen.findByRole("alert")).textContent).toMatch(/did not work/);
  });

  it("shows nothing where the browser cannot do push", async () => {
    const environment = async () => null;
    const { container } = render(
      <PushSettings publicKey={PUBLIC_KEY} about="x" environment={environment} />,
    );

    await Promise.resolve();

    expect(container.innerHTML).toBe("");
  });
});
