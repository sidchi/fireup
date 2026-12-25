import { describe, expect, it, vi } from "vitest";

import { createVideoLookup, simulatedLookup, youTubeLookup } from "./video-lookup";
import { parseYouTubeUrl } from "./youtube";

const ID = "abcDEF_12-3";

describe("parseYouTubeUrl", () => {
  it.each([
    `https://www.youtube.com/watch?v=${ID}&t=30s`,
    `http://youtube.com/watch?list=x&v=${ID}`,
    `https://m.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube.com/live/${ID}?feature=share`,
    `https://youtu.be/${ID}`,
    `  youtu.be/${ID}  `,
  ])("reads %s", (url) => {
    expect(parseYouTubeUrl(url)).toBe(ID);
  });

  it.each([
    "",
    "not a link",
    `https://youtube.com.example.com/watch?v=${ID}`,
    `https://example.com/https://youtu.be/${ID}`,
    `https://user@youtube.com/watch?v=${ID}`,
    `https://youtube.com:8443/watch?v=${ID}`,
    `javascript:alert("youtu.be/${ID}")`,
    `ftp://youtu.be/${ID}`,
    "https://youtu.be/tooshort",
    `https://youtu.be/${ID}x`,
    `https://youtube.com/channel/${ID}`,
    "https://youtube.com/watch",
  ])("refuses %s", (url) => {
    expect(parseYouTubeUrl(url)).toBeNull();
  });
});

describe("youTubeLookup", () => {
  const reply = (status: number, body: unknown = {}) =>
    vi.fn<typeof fetch>(async () => Response.json(body, { status }));

  it("asks YouTube's oEmbed for the rebuilt link", async () => {
    const fetcher = reply(200, { title: "Squat form", author_name: "Coach (demo)" });
    expect(await youTubeLookup(fetcher)(ID)).toEqual({
      status: "found",
      title: "Squat form",
      author: "Coach (demo)",
    });
    const url = new URL(fetcher.mock.calls[0]![0] as string);
    expect(url.origin + url.pathname).toBe("https://www.youtube.com/oembed");
    expect(url.searchParams.get("url")).toBe(`https://www.youtube.com/watch?v=${ID}`);
  });

  it.each([
    [404, "unavailable"],
    [401, "unavailable"],
    [429, "unknown"],
    [503, "unknown"],
    [200, "unknown"],
  ])("treats a bare %i as %s", async (status, expected) => {
    expect(await youTubeLookup(reply(status))(ID)).toEqual({ status: expected });
  });

  it("does not fail when the network does", async () => {
    const offline = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await youTubeLookup(offline)(ID)).toEqual({ status: "unknown" });
  });

  it("simulates only when asked, and never in production", () => {
    expect(createVideoLookup({ VIDEO_LOOKUP: "simulate" })).toBe(simulatedLookup);
    expect(createVideoLookup({})).not.toBe(simulatedLookup);
    expect(() => createVideoLookup({ VIDEO_LOOKUP: "simulate", VERCEL_ENV: "production" })).toThrow(
      /production/,
    );
  });
});
