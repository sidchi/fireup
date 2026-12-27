import type { Metadata } from "next";
import Link from "next/link";

import { AdminShell } from "@/components/admin-shell";
import { UserRole } from "@/generated/prisma/enums";
import { resultMessage, ROLE_LABELS } from "@/lib/admin/labels";
import { pageNumber } from "@/lib/admin/paging";
import { listUsers } from "@/lib/admin/users";
import { requireRole } from "@/lib/auth/server";
import { getPrisma } from "@/lib/db";
import { databaseProvider, resolveDatabaseUrl } from "@/lib/db-provider";

export const metadata: Metadata = { title: "Accounts" };

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; role?: string; page?: string; result?: string }>;
}) {
  const user = await requireRole("/admin/users", "ADMIN");
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q.slice(0, 100) : "";
  const role = Object.values(UserRole).find((value) => value === params.role);
  const page = pageNumber(params.page);
  const { users, hasMore } = await listUsers(
    getPrisma(),
    { query, role, page },
    databaseProvider(resolveDatabaseUrl(process.env)) === "postgresql",
  );
  const link = (to: number) =>
    `/admin/users?${new URLSearchParams({ q: query, role: role ?? "", page: String(to) })}`;

  return (
    <AdminShell title="Accounts" userName={user.name} notice={resultMessage(params.result)}>
      <form role="search" className="mt-6 flex flex-wrap items-end gap-3">
        <label className="text-sm">
          Name or email
          <input
            type="search"
            name="q"
            defaultValue={query}
            className="mt-1 block rounded-lg border border-neutral-300 px-3 py-2"
          />
        </label>
        <label className="text-sm">
          Role
          <select
            name="role"
            defaultValue={role ?? ""}
            className="mt-1 block rounded-lg border border-neutral-300 px-3 py-2"
          >
            <option value="">Any</option>
            {Object.values(UserRole).map((value) => (
              <option key={value} value={value}>
                {ROLE_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="bg-brand rounded-lg px-4 py-2 font-medium text-white">
          Search
        </button>
      </form>

      {users.length === 0 && <p className="mt-6 text-sm">No accounts match.</p>}
      <ul className="mt-4 divide-y divide-neutral-200">
        {users.map((account) => (
          <li key={account.id} className="py-2">
            <Link href={`/admin/users/${account.id}`} className="font-medium underline">
              {account.name}
            </Link>
            <p className="text-sm break-words text-neutral-600">
              {[
                ROLE_LABELS[account.role],
                account.trainerProfile?.businessName,
                account.email,
                account.suspendedAt && "Suspended",
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </li>
        ))}
      </ul>
      <p className="mt-4 flex gap-4 text-sm">
        {page > 1 && (
          <Link href={link(page - 1)} className="underline">
            Previous
          </Link>
        )}
        {hasMore && (
          <Link href={link(page + 1)} className="underline">
            Next
          </Link>
        )}
      </p>
    </AdminShell>
  );
}
