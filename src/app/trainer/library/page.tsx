import { redirect } from "next/navigation";

import { requireTrainerProfile } from "@/lib/trainer/require-profile";

export default async function LibraryPage() {
  await requireTrainerProfile("/trainer/library");
  redirect("/trainer/library/exercises");
}
