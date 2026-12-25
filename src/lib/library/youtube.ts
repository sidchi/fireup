/**
 * YouTube links. Only the video id is kept, and every URL the app shows is rebuilt from it, so
 * nothing a user pasted (tracking parameters, look-alike hosts, `javascript:`) reaches a page.
 */

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const WATCH_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com"]);
const PATH_PREFIXES = ["shorts", "embed", "live"];

/** The video id in a watch, short, embed, live or youtu.be link, or null. */
export function parseYouTubeUrl(input: string): string | null {
  const text = input.trim();
  // People paste "youtu.be/…" without a scheme.
  const url = URL.parse(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) return null;
  if (url.port || url.username || url.password) return null;

  const segments = url.pathname.split("/").filter(Boolean);
  let id: string | null | undefined;
  if (url.hostname === "youtu.be") {
    if (segments.length === 1) id = segments[0];
  } else if (WATCH_HOSTS.has(url.hostname)) {
    if (segments.length === 1 && segments[0] === "watch") id = url.searchParams.get("v");
    else if (segments.length === 2 && PATH_PREFIXES.includes(segments[0]!)) id = segments[1];
  }
  return id && VIDEO_ID.test(id) ? id : null;
}

export function watchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

export function thumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}
