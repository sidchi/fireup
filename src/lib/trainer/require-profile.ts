/** Page and action guard for trainer features. Server code only. */
import { redirect } from "next/navigation";

import { requireRole } from "@/lib/auth/server";
import { getPrisma } from "@/lib/db";

import { findTrainerProfile } from "./profile";

/** The signed-in trainer's profile; anyone not yet onboarded is sent to do that first. */
export async function requireTrainerProfile(path: string) {
  const user = await requireRole(path, "TRAINER");
  const profile = await findTrainerProfile(getPrisma(), user.id);
  if (!profile) redirect("/trainer/onboarding");
  return profile;
}
