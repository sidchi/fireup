import type { Metadata } from "next";

import { AreaShell } from "@/components/area-shell";
import { requireRole } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Trainer home" };

export default async function TrainerHomePage() {
  const user = await requireRole("/trainer", "TRAINER");
  return (
    <AreaShell title="Trainer home" userName={user.name}>
      <p>Your profile, clients and plans will appear here.</p>
    </AreaShell>
  );
}
