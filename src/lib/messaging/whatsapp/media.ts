/**
 * Downloading what clients send. Kept apart from the webhook so that Meta gets its answer
 * quickly, and so a failed download can be tried again while Meta still has the file.
 */
import { randomUUID } from "node:crypto";

import type { PrismaClient } from "@/generated/prisma/client";
import { safeReplyFileName, sniffReplyMediaType } from "@/lib/files/inspect";
import type { FileStore } from "@/lib/files/store";

import { ProviderError } from "../provider";

/** Meta's own ceiling for audio and video. */
export const MAX_REPLY_MEDIA_BYTES = 16 * 1024 * 1024;
const BATCH = 20;

export interface MediaSource {
  /** Throws `ProviderError`: `permanent` when trying again cannot help. */
  download(mediaId: string, maxBytes: number): Promise<Uint8Array<ArrayBuffer>>;
}

export type MediaSummary = Record<"stored" | "rejected" | "pending", number>;

async function fetchOne(
  prisma: PrismaClient,
  store: FileStore,
  source: MediaSource,
  reply: {
    id: string;
    providerMediaId: string;
    mediaFileName: string | null;
    mediaContentType: string | null;
  },
): Promise<keyof MediaSummary> {
  const { id, providerMediaId, mediaFileName, mediaContentType } = reply;
  const waiting = { id, providerMediaId };
  const giveUp = async (mediaError: string) => {
    await prisma.reply.updateMany({
      where: waiting,
      data: { providerMediaId: null, mediaError },
    });
    return "rejected" as const;
  };
  const later = async (mediaError: string) => {
    await prisma.reply.updateMany({ where: waiting, data: { mediaError } });
    return "pending" as const;
  };

  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = await source.download(providerMediaId, MAX_REPLY_MEDIA_BYTES);
  } catch (error) {
    if (!(error instanceof ProviderError)) return later("unexpected-error");
    return error.kind === "permanent" ? giveUp(error.code) : later(error.code);
  }
  const contentType = sniffReplyMediaType(bytes, mediaContentType ?? "");
  if (!contentType) return giveUp("type");

  const mediaKey = `replies/${randomUUID()}`;
  try {
    await store.put(mediaKey, bytes, contentType);
  } catch {
    return later("storage");
  }
  const { count } = await prisma.reply.updateMany({
    where: waiting,
    data: {
      mediaKey,
      mediaContentType: contentType,
      mediaFileName: safeReplyFileName(mediaFileName ?? "", contentType),
      mediaSizeBytes: bytes.length,
      providerMediaId: null,
      mediaError: null,
    },
  });
  // Another run stored it first, or the reply was deleted meanwhile.
  if (count === 0) await store.delete([mediaKey]);
  return "stored";
}

/**
 * Downloads the files still waiting: those of `replyIds`, or the newest of all (for a scheduled
 * retry). Safe to run twice. `keepGoing` lets a caller with limited time stop between files.
 * Returns counts only, which are safe to log.
 */
export async function fetchReplyMedia(
  prisma: PrismaClient,
  store: FileStore,
  source: MediaSource,
  replyIds?: string[],
  keepGoing: () => boolean = () => true,
): Promise<MediaSummary> {
  const replies = await prisma.reply.findMany({
    where: { providerMediaId: { not: null }, ...(replyIds && { id: { in: replyIds } }) },
    select: { id: true, providerMediaId: true, mediaFileName: true, mediaContentType: true },
    orderBy: { receivedAt: "desc" },
    take: BATCH,
  });
  const summary: MediaSummary = { stored: 0, rejected: 0, pending: 0 };
  for (const reply of replies) {
    if (!keepGoing()) break;
    const providerMediaId = reply.providerMediaId!;
    summary[await fetchOne(prisma, store, source, { ...reply, providerMediaId })] += 1;
  }
  return summary;
}
