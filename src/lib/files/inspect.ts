/** What an upload really is, and a safe name for it. Nothing the browser claims is trusted. */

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
  const base = name
    .split(/[/\\]/)
    .pop()!
    .replace(/[\p{Cc}\p{Cf}"<>:|?*]/gu, "")
    .trim()
    .replace(/^\.+/, "");
  const dot = base.lastIndexOf(".");
  const extension = dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
  const agrees = EXTENSIONS[type].includes(extension);
  const stem = (agrees ? base.slice(0, dot) : base) || "file";
  const suffix = `.${agrees ? extension : EXTENSIONS[type][0]}`;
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
