import { withRole } from "@/lib/auth/server";

export const GET = withRole(["TRAINER", "CLIENT", "ADMIN"], async (_request, { id, name, role }) =>
  Response.json({ id, name, role }, { headers: { "Cache-Control": "no-store" } }),
);
