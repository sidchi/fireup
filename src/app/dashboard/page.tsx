import { redirect } from "next/navigation";

import { HOME_PATHS } from "@/lib/auth/access";
import { getCurrentUser } from "@/lib/auth/server";

/** Where sign-in lands: sends each role to its own area. */
export default async function DashboardPage() {
  const user = await getCurrentUser();
  redirect(user ? HOME_PATHS[user.role] : "/signin");
}
