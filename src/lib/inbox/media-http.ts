/** Serves a file a client sent, apart from the route so it can be tested without cookies. */
import type { PrismaClient } from "@/generated/prisma/client";
import { contentDisposition } from "@/lib/files/inspect";
import type { FileStore } from "@/lib/files/store";

export async function serveReplyMedia(
  prisma: PrismaClient,
  store: FileStore,
  userId: string,
  replyId: string,
): Promise<Response> {
  // Only the trainer whose conversation it is. "Not yours" reads the same as "no such file".
  const reply = await prisma.reply.findUnique({
    where: { id: replyId, clientProfile: { trainer: { userId } } },
    select: { mediaKey: true, mediaContentType: true, mediaFileName: true },
  });
  const body = reply?.mediaKey ? await store.get(reply.mediaKey) : null;
  if (!body) {
    return Response.json(
      { error: "not_found" },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }
  const contentType = reply!.mediaContentType ?? "application/octet-stream";
  return new Response(body, {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": contentDisposition(reply!.mediaFileName ?? "file", contentType),
      // What a client sent is untrusted: never run anything in it with this site's rights.
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, no-store",
    },
  });
}
