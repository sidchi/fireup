// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import OfflinePage from "./offline/page";
import HomePage from "./page";

afterEach(cleanup);

describe("pages", () => {
  it("introduces the three roles on the home page", () => {
    render(<HomePage />);

    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(["Trainers and dietitians", "Clients", "Admins"]);
  });

  it("offers a no-JavaScript retry on the offline page", () => {
    render(<OfflinePage />);

    expect(screen.getByText("Try again").getAttribute("href")).toBe("");
  });
});
