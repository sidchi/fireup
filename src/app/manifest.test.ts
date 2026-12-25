import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import manifest from "./manifest";

/** Width and height from a PNG's IHDR chunk. */
function pngSize(path: string): string {
  const header = readFileSync(path).subarray(16, 24);
  return `${header.readUInt32BE(0)}x${header.readUInt32BE(4)}`;
}

describe("web app manifest", () => {
  const { icons = [], ...rest } = manifest();

  it("has what browsers require to offer installation", () => {
    expect(rest).toMatchObject({ name: "fireup", start_url: "/", display: "standalone" });
    expect(icons.map((icon) => icon.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    expect(icons.some((icon) => icon.purpose === "maskable")).toBe(true);
  });

  it.each(icons)("ships $src at its declared size", ({ src, sizes }) => {
    expect(pngSize(`public${src}`)).toBe(sizes);
  });
});
