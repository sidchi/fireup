import { withRole } from "@/lib/auth/server";
import { getPrisma } from "@/lib/db";
import { createFileStore } from "@/lib/files/create";
import { receiveAttachment } from "@/lib/plan/attachment-http";

export const POST = withRole(
  ["TRAINER"],
  async (request, user, { params }: { params: Promise<{ id: string }> }) =>
    receiveAttachment(getPrisma(), createFileStore(process.env), user, (await params).id, request),
);
