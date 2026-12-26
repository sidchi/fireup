/** What a file really is, and a safe name for it. Nothing the sender claims is trusted. */

type FileType = "application/pdf" | "image/jpeg" | "image/png" | "image/webp";

const SIGNATURES: { type: FileType; parts: [offset: number, bytes: string][] }[] = [
  { type: "application/pdf", parts: [[0, "%PDF-"]] },
  { type: "image/jpeg", parts: [[0, "\xff\xd8\xff"]] },
  { type: "image/png", parts: [[0, "\x89PNG\r\n\x1a\n"]] },
  {
    type: "image/webp",
    parts: [
      [0, "RIFF"],
      [8, "WEBP"],
    ],
  },
];

/**
 * The type the leading bytes declare, or null for anything but a PDF or a JPEG, PNG or WebP
 * image. SVG is left out on purpose: it can carry script.
 */
export function sniffFileType(bytes: Uint8Array): FileType | null {
  const matches = ([offset, expected]: [number, string]) =>
    [...expected].every((char, index) => bytes[offset + index] === char.charCodeAt(0));
  return SIGNATURES.find(({ parts }) => parts.every(matches))?.type ?? null;
}

const has = (bytes: Uint8Array, offset: number, expected: string) =>
  [...expected].every((char, index) => bytes[offset + index] === char.charCodeAt(0));

/** MP4 family brands that hold video or voice. HEIC photos share the container, so it matters. */
const MP4_BRANDS = ["isom", "iso2", "mp41", "mp42", "avc1", "M4A ", "3gp4", "3gp5", "3gp6"];

export type ReplyMediaType =
  FileType | "audio/ogg" | "audio/mpeg" | "audio/amr" | "audio/mp4" | "video/mp4" | "video/3gpp";

/**
 * Like `sniffFileType`, plus what a phone records: voice notes and short videos. `declared` only
 * decides whether an MP4 container is audio or video, which its first bytes do not say.
 */
export function sniffReplyMediaType(bytes: Uint8Array, declared: string): ReplyMediaType | null {
  const known = sniffFileType(bytes);
  if (known) return known;
  if (has(bytes, 0, "OggS")) return "audio/ogg";
  if (has(bytes, 0, "ID3")) return "audio/mpeg";
  if (has(bytes, 0, "#!AMR")) return "audio/amr";
  if (has(bytes, 4, "ftyp") && MP4_BRANDS.some((brand) => has(bytes, 8, brand))) {
    if (declared.startsWith("audio/")) return "audio/mp4";
    return has(bytes, 8, "3gp") ? "video/3gpp" : "video/mp4";
  }
  return null;
}

const EXTENSIONS: Record<FileType, string[]> = {
  "application/pdf": ["pdf"],
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
};

export const MAX_FILE_NAME_LENGTH = 100;

/**
 * A name fit to show and to offer as a download: no directories, control or direction-override
 * characters, and an extension that agrees with the content.
 */
export function safeFileName(name: string, type: FileType): string {
  return named(name, type, EXTENSIONS[type], "file");
}

const RECORDED: Record<Exclude<ReplyMediaType, FileType>, string[]> = {
  "audio/ogg": ["ogg", "opus"],
  "audio/mpeg": ["mp3"],
  "audio/amr": ["amr"],
  "audio/mp4": ["m4a", "mp4"],
  "video/mp4": ["mp4"],
  "video/3gpp": ["3gp"],
};

/** `safeFileName` for anything a client can send. */
export function safeReplyFileName(name: string, type: ReplyMediaType): string {
  // With no name of its own, the kind says more than "file": "audio.ogg", "image.jpg".
  return named(name, type, { ...EXTENSIONS, ...RECORDED }[type], type.split("/")[0]!);
}

function named(name: string, type: ReplyMediaType, extensions: string[], fallback: string) {
  const base = name
    .split(/[/\\]/)
    .pop()!
    .replace(/[\p{Cc}\p{Cf}"<>:|?*]/gu, "")
    .trim()
    .replace(/^\.+/, "");
  const dot = base.lastIndexOf(".");
  const extension = dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
  const agrees = extensions.includes(extension);
  const stem = (agrees ? base.slice(0, dot) : base) || fallback;
  const suffix = `.${agrees ? extension : extensions[0]}`;
  // By code point, so a cut never splits a surrogate pair.
  return [...stem].slice(0, MAX_FILE_NAME_LENGTH - suffix.length).join("") + suffix;
}

/** Images open in the page; PDFs download. The plain `filename` is a fallback for old agents. */
export function contentDisposition(fileName: string, contentType: string): string {
  const kind = contentType.startsWith("image/") ? "inline" : "attachment";
  const ascii = fileName.replace(/[^\x20-\x7e]|["\\%]/g, "_");
  const encoded = encodeURIComponent(fileName).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
