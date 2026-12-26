import { withRole } from "@/lib/auth/server";
import { getPrisma } from "@/lib/db";
import { createFileStore } from "@/lib/files/create";
import { serveReplyMedia } from "@/lib/inbox/media-http";

export const GET = withRole(
  ["TRAINER"],
  async (_request, user, { params }: { params: Promise<{ id: string }> }) =>
    serveReplyMedia(getPrisma(), createFileStore(process.env), user.id, (await params).id),
);
