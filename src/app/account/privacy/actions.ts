"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { requireRole } from "@/lib/auth/server";
import { createBilling } from "@/lib/billing/create";
import { getPrisma } from "@/lib/db";
import { createFileStore } from "@/lib/files/create";
import { setConsent } from "@/lib/privacy/consent-settings";
import { deleteAccount } from "@/lib/privacy/delete";
import { DELETE_CONFIRMATION } from "@/lib/privacy/policy";

const PATH = "/account/privacy";
/** NextAuth's cookie, which has the prefix when served over HTTPS. */
const SESSION_COOKIES = ["next-auth.session-token", "__Secure-next-auth.session-token"];

const field = (data: FormData, name: string) => {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
};

export async function changeConsent(data: FormData): Promise<void> {
  const user = await requireRole(PATH, "CLIENT");
  const result = await setConsent(
    getPrisma(),
    user.id,
    { clientProfileId: field(data, "clientProfileId"), channelId: field(data, "channelId") },
    field(data, "allow") === "yes",
  );
  revalidatePath(PATH);
  redirect(`${PATH}?result=${result}`);
}

export async function deleteMyAccount(data: FormData): Promise<void> {
  const user = await requireRole(PATH, "TRAINER", "CLIENT", "ADMIN");
  if (field(data, "confirm") !== DELETE_CONFIRMATION) redirect(`${PATH}?result=confirm`);
  const result = await deleteAccount(
    getPrisma(),
    {
      files: createFileStore(process.env),
      billing: createBilling(process.env)?.provider ?? null,
    },
    { actorId: user.id, userId: user.id },
  );
  if (result !== "deleted") redirect(`${PATH}?result=${result}`);

  // The session no longer resolves to anyone; dropping the cookie tidies up the device.
  const jar = await cookies();
  for (const name of SESSION_COOKIES) jar.delete(name);
  redirect("/account/deleted");
}
