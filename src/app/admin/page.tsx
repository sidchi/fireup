import type { Metadata } from "next";

import { AreaShell } from "@/components/area-shell";
import { requireRole } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Administration" };

export default async function AdminHomePage() {
  const user = await requireRole("/admin", "ADMIN");
  return (
    <AreaShell title="Administration" userName={user.name}>
      <p>Account and delivery controls will appear here.</p>
    </AreaShell>
  );
}
