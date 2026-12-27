import type { Metadata } from "next";
import Link from "next/link";

import { AdminShell } from "@/components/admin-shell";
import { listAudit } from "@/lib/admin/audit";
import { AUDIT_LABELS } from "@/lib/admin/labels";
import { pageNumber } from "@/lib/admin/paging";
import { requireRole } from "@/lib/auth/server";
import { getPrisma } from "@/lib/db";

export const metadata: Metadata = { title: "Audit log" };

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const user = await requireRole("/admin/audit", "ADMIN");
  const page = pageNumber((await searchParams).page);
  const { events, hasMore } = await listAudit(getPrisma(), page);

  return (
    <AdminShell title="Audit log" userName={user.name}>
      {events.length === 0 && <p className="mt-6 text-sm">Nothing recorded.</p>}
      <ul className="mt-4 divide-y divide-neutral-200">
        {events.map((event) => (
          <li key={event.id} className="py-2 text-sm">
            <p>
              <span className="font-medium">{AUDIT_LABELS[event.action]}</span>
              {" · "}
              <Link href={`/admin/users/${event.targetUserId}`} className="underline">
                {event.targetName ?? "Deleted account"}
              </Link>
              {event.detail && <span className="break-all"> · {event.detail}</span>}
            </p>
            <p className="text-neutral-600">
              {event.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC by{" "}
              {event.actorName ?? "a deleted account"}
            </p>
          </li>
        ))}
      </ul>
      <p className="mt-4 flex gap-4 text-sm">
        {page > 1 && (
          <Link href={`/admin/audit?page=${page - 1}`} className="underline">
            Newer
          </Link>
        )}
        {hasMore && (
          <Link href={`/admin/audit?page=${page + 1}`} className="underline">
            Older
          </Link>
        )}
      </p>
    </AdminShell>
  );
}
