/**
 * Files attached to a session. The database row decides who may read a file; the store only
 * holds bytes under random keys. Rows are written after the bytes and removed before them, so a
 * failure can leave an unreferenced blob but never a row that points at nothing.
 */
import { randomUUID } from "node:crypto";

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { UserRole } from "@/generated/prisma/enums";
import { safeFileName, sniffFileType } from "@/lib/files/inspect";
import type { FileStore } from "@/lib/files/store";

import { PLAN_LIMITS } from "./limits";

export type UploadError =
  "not-found" | "empty" | "too-large" | "type" | "too-many" | "quota" | "failed";

export type UploadResult = { ok: true; id: string } | { ok: false; reason: UploadError };

/** Removes bytes whose rows are gone. A failure is logged, not surfaced: nothing can read them. */
export async function removeBlobs(store: FileStore, keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  try {
    await store.delete(keys);
  } catch {
    // Keys are random, so they are safe to log and are what a clean-up needs.
    console.error("Could not delete stored files:", keys.join(", "));
  }
}

export async function addAttachment(
  prisma: PrismaClient,
  store: FileStore,
  trainerId: string,
  sessionId: string,
  file: { name: string; bytes: Uint8Array },
): Promise<UploadResult> {
  const { name, bytes } = file;
  const session = await prisma.session.findUnique({
    where: { id: sessionId, plan: { clientProfile: { trainerId } } },
    select: { _count: { select: { attachments: true } } },
  });
  if (!session) return { ok: false, reason: "not-found" };
  if (bytes.length === 0) return { ok: false, reason: "empty" };
  if (bytes.length > PLAN_LIMITS.fileBytes) return { ok: false, reason: "too-large" };
  const contentType = sniffFileType(bytes);
  if (!contentType) return { ok: false, reason: "type" };
  if (session._count.attachments >= PLAN_LIMITS.filesPerSession) {
    return { ok: false, reason: "too-many" };
  }
  const { _sum } = await prisma.attachment.aggregate({
    where: { session: { plan: { clientProfile: { trainerId } } } },
    _sum: { sizeBytes: true },
  });
  if ((_sum.sizeBytes ?? 0) + bytes.length > PLAN_LIMITS.trainerBytes) {
    return { ok: false, reason: "quota" };
  }

  const storageKey = `attachments/${randomUUID()}`;
  await store.put(storageKey, bytes, contentType);
  try {
    const { id } = await prisma.attachment.create({
      data: {
        sessionId,
        storageKey,
        fileName: safeFileName(name, contentType),
        contentType,
        sizeBytes: bytes.length,
      },
    });
    return { ok: true, id };
  } catch (error) {
    await removeBlobs(store, [storageKey]);
    throw error;
  }
}

/** Returns the session the file was on, or null if it is not this trainer's. */
export async function deleteAttachment(
  prisma: PrismaClient,
  store: FileStore,
  trainerId: string,
  id: string,
): Promise<string | null> {
  const attachment = await prisma.attachment.findUnique({
    where: { id, session: { plan: { clientProfile: { trainerId } } } },
  });
  if (!attachment) return null;
  await prisma.attachment.deleteMany({ where: { id } });
  await removeBlobs(store, [attachment.storageKey]);
  return attachment.sessionId;
}

/**
 * The attachment, if this user may read it: the trainer who owns it, or the client it is for
 * once the session is scheduled and not skipped. Nobody else, administrators included.
 */
export function findReadableAttachment(
  prisma: PrismaClient,
  user: { id: string; role: UserRole },
  id: string,
) {
  let session: Prisma.SessionWhereInput;
  if (user.role === "TRAINER") {
    session = { plan: { clientProfile: { trainer: { userId: user.id } } } };
  } else if (user.role === "CLIENT") {
    session = {
      startsAt: { not: null },
      status: { not: "SKIPPED" },
      plan: { clientProfile: { userId: user.id } },
    };
  } else return Promise.resolve(null);
  return prisma.attachment.findFirst({ where: { id, session } });
}
