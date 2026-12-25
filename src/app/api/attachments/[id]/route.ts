import { withRole } from "@/lib/auth/server";
import { getPrisma } from "@/lib/db";
import { createFileStore } from "@/lib/files/create";
import { serveAttachment } from "@/lib/plan/attachment-http";

export const GET = withRole(
  ["TRAINER", "CLIENT"],
  async (_request, user, { params }: { params: Promise<{ id: string }> }) =>
    serveAttachment(getPrisma(), createFileStore(process.env), user, (await params).id),
);
