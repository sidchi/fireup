/** The HTTP side of attachments, apart from the route files so it can be tested without cookies. */
import type { PrismaClient } from "@/generated/prisma/client";
import type { UserRole } from "@/generated/prisma/enums";
import { contentDisposition } from "@/lib/files/inspect";
import type { FileStore } from "@/lib/files/store";
import { findTrainerProfile } from "@/lib/trainer/profile";

import { addAttachment, findReadableAttachment, type UploadError } from "./attachments";
import { PLAN_LIMITS } from "./limits";

type User = { id: string; role: UserRole };

/** Room for the multipart boundaries and headers around the file. */
const MULTIPART_OVERHEAD = 16 * 1024;

const notFound = () =>
  Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });

export async function serveAttachment(
  prisma: PrismaClient,
  store: FileStore,
  user: User,
  id: string,
): Promise<Response> {
  // "Not yours" and "does not exist" get the same answer, so ids reveal nothing.
  const attachment = await findReadableAttachment(prisma, user, id);
  if (!attachment) return notFound();
  const body = await store.get(attachment.storageKey);
  if (!body) return notFound();
  return new Response(body, {
    headers: {
      "Content-Type": attachment.contentType,
      "Content-Disposition": contentDisposition(attachment.fileName, attachment.contentType),
      // Health data: not for shared caches, and not left behind on a shared phone.
      "Cache-Control": "private, no-store",
    },
  });
}

/**
 * Takes a plain multipart form post, so uploading needs no script, and answers with a redirect
 * back to the session page, carrying the error if there was one.
 */
export async function receiveAttachment(
  prisma: PrismaClient,
  store: FileStore,
  user: User,
  sessionId: string,
  request: Request,
): Promise<Response> {
  const back = (error?: UploadError) =>
    new Response(null, {
      status: 303,
      headers: {
        Location: `/trainer/sessions/${encodeURIComponent(sessionId)}${error ? `?upload=${error}` : ""}`,
      },
    });

  const profile = await findTrainerProfile(prisma, user.id);
  if (!profile) return notFound();

  // Refuse an oversized body before buffering it. Browsers always declare a form post's length.
  const length = Number(request.headers.get("content-length") ?? Number.NaN);
  if (!(length <= PLAN_LIMITS.fileBytes + MULTIPART_OVERHEAD)) return back("too-large");

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return back("empty");

  try {
    const result = await addAttachment(prisma, store, profile.id, sessionId, {
      name: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
    });
    if (result.ok) return back();
    return result.reason === "not-found" ? notFound() : back(result.reason);
  } catch (error) {
    // The message may quote a file name, so only the kind of failure is logged.
    console.error("Upload failed:", error instanceof Error ? error.name : typeof error);
    return back("failed");
  }
}
