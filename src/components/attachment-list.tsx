import type { UploadError } from "@/lib/plan/attachments";
import { PLAN_LIMITS } from "@/lib/plan/limits";

const MB = 1024 * 1024;

const ERRORS: Record<UploadError, string> = {
  "not-found": "That session no longer exists.",
  empty: "Choose a file first.",
  "too-large": `That file is over ${PLAN_LIMITS.fileBytes / MB} MB.`,
  type: "Only PDF, JPEG, PNG and WebP files can be attached.",
  "too-many": `A session holds at most ${PLAN_LIMITS.filesPerSession} files. Remove one first.`,
  quota: "Your file storage is full. Delete some files first.",
  failed: "The file could not be saved. Try again.",
};

const size = (bytes: number) =>
  bytes < MB ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / MB).toFixed(1)} MB`;

/** A session's files, with a plain multipart form to add one. */
export function AttachmentList({
  sessionId,
  files,
  error,
  remove,
}: {
  sessionId: string;
  files: { id: string; fileName: string; sizeBytes: number }[];
  /** The `upload` query parameter after a rejected upload. */
  error?: string;
  remove: (data: FormData) => Promise<void>;
}) {
  return (
    <section aria-labelledby="files-heading" className="mt-8">
      <h2 id="files-heading" className="font-semibold">
        Files
      </h2>
      {error && Object.hasOwn(ERRORS, error) && (
        <p role="alert" className="mt-2 rounded-lg bg-red-50 p-3 text-sm text-red-800">
          {ERRORS[error as UploadError]}
        </p>
      )}
      <ul className="mt-2 divide-y divide-neutral-200">
        {files.map((file) => (
          <li key={file.id} className="flex items-center justify-between gap-4 py-2">
            <div className="min-w-0">
              <a href={`/api/attachments/${file.id}`} className="break-words underline">
                {file.fileName}
              </a>
              <p className="text-sm text-neutral-600">{size(file.sizeBytes)}</p>
            </div>
            <form action={remove}>
              <input type="hidden" name="id" value={file.id} />
              <button type="submit" className="text-sm text-red-700 underline">
                Remove<span className="sr-only"> {file.fileName}</span>
              </button>
            </form>
          </li>
        ))}
      </ul>
      {files.length === 0 && <p className="text-sm">No files attached.</p>}
      <form
        action={`/api/sessions/${sessionId}/attachments`}
        method="post"
        encType="multipart/form-data"
        className="mt-4 space-y-3"
      >
        <label className="block text-sm font-medium">
          PDF or image, up to {PLAN_LIMITS.fileBytes / MB} MB
          <input
            type="file"
            name="file"
            required
            accept="application/pdf,image/jpeg,image/png,image/webp"
            className="mt-1 block w-full text-base"
          />
        </label>
        <button type="submit" className="bg-brand rounded-lg px-4 py-2 font-semibold text-white">
          Upload file
        </button>
      </form>
    </section>
  );
}
