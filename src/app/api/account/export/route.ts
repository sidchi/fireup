import { withRole } from "@/lib/auth/server";
import { getPrisma } from "@/lib/db";
import { serveExport } from "@/lib/privacy/export-http";

export const GET = withRole(["TRAINER", "CLIENT", "ADMIN"], (_request, user) =>
  serveExport(getPrisma(), user),
);
