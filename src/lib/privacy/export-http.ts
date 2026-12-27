/** The HTTP side of the export, apart from the route file so it can be tested without cookies. */
import type { PrismaClient } from "@/generated/prisma/client";
import type { UserRole } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/admin/audit";
import { consumeRateLimit } from "@/lib/rate-limit";

import { exportAccount } from "./export";
import { EXPORT_LIMIT } from "./policy";

const NO_STORE = { "Cache-Control": "private, no-store" };

export async function serveExport(
  prisma: PrismaClient,
  user: { id: string; role: UserRole },
  now: Date = new Date(),
): Promise<Response> {
  const limit = { scope: "export", subject: user.id, ...EXPORT_LIMIT };
  if (!(await consumeRateLimit(prisma, limit, now))) {
    return Response.json({ error: "too_many_exports" }, { status: 429, headers: NO_STORE });
  }
  // Recorded first: better an entry for a download that failed than a download with none.
  await prisma.$transaction((tx) =>
    recordAudit(
      tx,
      { actorId: user.id, action: "DATA_EXPORTED", targetUserId: user.id, detail: user.role },
      now,
    ),
  );
  const data = await exportAccount(prisma, user.id, now);
  if (!data) return Response.json({ error: "not_found" }, { status: 404, headers: NO_STORE });
  const fileName = `fireup-export-${now.toISOString().slice(0, 10)}.json`;
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      ...NO_STORE,
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileName}"`,
    },
  });
}
