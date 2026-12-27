"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import type { SubscriptionTier, SuspensionReason } from "@/generated/prisma/enums";
import { SUSPENSION_LABELS, TIER_LABELS } from "@/lib/admin/labels";
import {
  grantAdmin,
  type ManageResult,
  retryDeadLetter,
  revokeAdmin,
  setQuota,
  setTier,
  suspendUser,
  unsuspendUser,
} from "@/lib/admin/manage";
import { parseQuota } from "@/lib/admin/tiers";
import { requireRole } from "@/lib/auth/server";
import { getPrisma } from "@/lib/db";

const field = (data: FormData, name: string) => {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
};

/** A server action is a public endpoint: it checks the role and distrusts every field. */
async function admin() {
  return (await requireRole("/admin", "ADMIN")).id;
}

function finish(path: string, result: ManageResult | "invalid"): never {
  revalidatePath("/admin", "layout");
  redirect(`${path}?result=${result}`);
}

const userPath = (userId: string) => `/admin/users/${encodeURIComponent(userId)}`;

/** An action on one account, named by the form's `userId`. */
async function onUser(
  data: FormData,
  run: (actorId: string, userId: string) => Promise<ManageResult | "invalid">,
) {
  const actorId = await admin();
  const userId = field(data, "userId");
  finish(userPath(userId), await run(actorId, userId));
}

export async function suspend(data: FormData): Promise<void> {
  const reason = field(data, "reason");
  await onUser(data, async (actorId, userId) =>
    Object.hasOwn(SUSPENSION_LABELS, reason)
      ? suspendUser(getPrisma(), actorId, userId, reason as SuspensionReason)
      : "invalid",
  );
}

export async function unsuspend(data: FormData): Promise<void> {
  await onUser(data, (actorId, userId) => unsuspendUser(getPrisma(), actorId, userId));
}

export async function makeAdmin(data: FormData): Promise<void> {
  await onUser(data, (actorId, userId) => grantAdmin(getPrisma(), actorId, userId));
}

export async function removeAdmin(data: FormData): Promise<void> {
  await onUser(data, (actorId, userId) => revokeAdmin(getPrisma(), actorId, userId));
}

export async function changeTier(data: FormData): Promise<void> {
  const tier = field(data, "tier");
  await onUser(data, async (actorId, userId) =>
    Object.hasOwn(TIER_LABELS, tier)
      ? setTier(getPrisma(), actorId, userId, tier as SubscriptionTier)
      : "invalid",
  );
}

export async function changeQuota(data: FormData): Promise<void> {
  const quota = parseQuota(field(data, "quota"));
  await onUser(data, async (actorId, userId) =>
    quota === null ? "invalid" : setQuota(getPrisma(), actorId, userId, quota),
  );
}

export async function retryMessage(data: FormData): Promise<void> {
  const actorId = await admin();
  finish("/admin", await retryDeadLetter(getPrisma(), actorId, field(data, "messageId")));
}
