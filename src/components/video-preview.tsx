import { thumbnailUrl, watchUrl } from "@/lib/library/youtube";

/** A thumbnail that opens the video. No embedded player, so no YouTube scripts run here. */
export function VideoPreview({
  videoId,
  title,
  author,
}: {
  videoId: string;
  title: string | null;
  author: string | null;
}) {
  return (
    <a
      href={watchUrl(videoId)}
      target="_blank"
      rel="noreferrer"
      className="mt-2 flex items-center gap-3 text-sm underline"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a small remote thumbnail */}
      <img
        src={thumbnailUrl(videoId)}
        alt=""
        width={96}
        height={72}
        loading="lazy"
        referrerPolicy="no-referrer"
        className="rounded-md bg-neutral-200"
      />
      <span>
        {title ?? "Watch on YouTube"}
        {author && <span className="block text-neutral-600">{author}</span>}
      </span>
    </a>
  );
}
