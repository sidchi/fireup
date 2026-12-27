import Link from "next/link";
import type { ReactNode } from "react";

import { AreaShell } from "./area-shell";

const LINKS = [
  ["/admin", "Overview"],
  ["/admin/users", "Accounts"],
  ["/admin/audit", "Audit log"],
] as const;

/** Frame for the admin pages: their navigation and the outcome of the last action. */
export function AdminShell({
  title,
  userName,
  notice,
  children,
}: {
  title: string;
  userName: string;
  notice?: string | null;
  children: ReactNode;
}) {
  return (
    <AreaShell title={title} userName={userName}>
      <nav aria-label="Administration" className="flex flex-wrap gap-4">
        {LINKS.map(([href, label]) => (
          <Link key={href} href={href} className="underline">
            {label}
          </Link>
        ))}
      </nav>
      {notice && (
        <p role="status" className="mt-4 rounded-lg bg-neutral-100 p-3 text-sm">
          {notice}
        </p>
      )}
      {children}
    </AreaShell>
  );
}
