import type { Metadata } from "next";

import { AreaShell } from "@/components/area-shell";
import { requireRole } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Your plan" };

export default async function ClientHomePage() {
  const user = await requireRole("/client", "CLIENT");
  return (
    <AreaShell title="Your plan" userName={user.name}>
      <p>Your sessions and meal plans will appear here.</p>
    </AreaShell>
  );
}
