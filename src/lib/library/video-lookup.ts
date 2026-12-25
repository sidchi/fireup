/** Asks YouTube what a video is, behind an interface so tests never leave the machine. */
import { watchUrl } from "./youtube";

export type VideoInfo =
  | { status: "found"; title: string; author: string }
  /** YouTube says it cannot be shown: deleted, private or not embeddable. */
  | { status: "unavailable" }
  /** YouTube could not be asked. Not a reason to refuse the link. */
  | { status: "unknown" };

export type VideoLookup = (videoId: string) => Promise<VideoInfo>;

const TIMEOUT_MS = 4000;
const MAX_TEXT = 200;
const UNAVAILABLE = new Set([400, 401, 403, 404]);

/** YouTube's public oEmbed endpoint. The host is fixed; only the validated id varies. */
export function youTubeLookup(fetcher: typeof fetch = fetch): VideoLookup {
  return async (videoId) => {
    const query = new URLSearchParams({ url: watchUrl(videoId), format: "json" });
    try {
      const response = await fetcher(`https://www.youtube.com/oembed?${query}`, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
      if (UNAVAILABLE.has(response.status)) return { status: "unavailable" };
      if (!response.ok) return { status: "unknown" };
      const body = (await response.json()) as { title?: unknown; author_name?: unknown };
      if (typeof body.title !== "string" || typeof body.author_name !== "string") {
        return { status: "unknown" };
      }
      return {
        status: "found",
        title: body.title.slice(0, MAX_TEXT),
        author: body.author_name.slice(0, MAX_TEXT),
      };
    } catch {
      return { status: "unknown" };
    }
  };
}

/** Offline stand-in. Ids starting "missing" behave like deleted videos. */
export const simulatedLookup: VideoLookup = async (videoId) =>
  videoId.startsWith("missing")
    ? { status: "unavailable" }
    : { status: "found", title: `Demo video ${videoId}`, author: "Simulator" };

export function createVideoLookup(env: Record<string, string | undefined>): VideoLookup {
  if (env.VIDEO_LOOKUP !== "simulate") return youTubeLookup();
  if (env.VERCEL_ENV === "production") {
    throw new Error("VIDEO_LOOKUP=simulate is not allowed in production.");
  }
  return simulatedLookup;
}
