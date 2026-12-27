/**
 * Erasing an account. The database does most of it: everything a person owns hangs off their
 * user row and cascades. What this adds is what cascades cannot reach: stored files, invites and
 * sign-in links that hold their addresses, and client accounts that would be left empty.
 */
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { recordAudit } from "@/lib/admin/audit";
import type { BillingProvider } from "@/lib/billing/provider";
import { syncCustomer } from "@/lib/billing/sync";
import type { FileStore } from "@/lib/files/store";
import { removeBlobs } from "@/lib/plan/attachments";

export type DeleteResult =
  | "deleted"
  | "not-found"
  /** Someone else's account, and the actor may not erase it. */
  | "not-allowed"
  /** Deleting would leave no admin. */
  | "last-admin"
  /** A subscription would go on charging a card with no account to cancel it from. */
  | "subscription-active"
  /** The payment provider could not be asked, so we cannot tell. */
  | "billing-unavailable";

export type DeleteDeps = {
  files: FileStore;
  /** Null when payments are not configured. */
  billing: BillingProvider | null;
};

/** Refuses while the trainer is still being charged, asking the provider rather than our copy. */
async function checkSubscription(
  prisma: PrismaClient,
  billing: BillingProvider | null,
  userId: string,
): Promise<"subscription-active" | "billing-unavailable" | null> {
  const where = { trainer: { userId } };
  const account = await prisma.billingAccount.findFirst({
    where,
    select: { customerId: true },
  });
  if (!account) return null;
  if (billing) {
    try {
      await syncCustomer(prisma, billing, account.customerId);
    } catch {
      return "billing-unavailable";
    }
  }
  const renewing = await prisma.billingAccount.count({
    where: { ...where, entitled: true, cancelAtPeriodEnd: false },
  });
  return renewing > 0 ? "subscription-active" : null;
}

/** Storage keys of every file under the matching relationships. */
async function fileKeys(tx: Prisma.TransactionClient, where: Prisma.ClientProfileWhereInput) {
  const attachments = await tx.attachment.findMany({
    where: { session: { plan: { clientProfile: where } } },
    select: { storageKey: true },
  });
  const media = await tx.reply.findMany({
    where: { clientProfile: where, mediaKey: { not: null } },
    select: { mediaKey: true },
  });
  return [...attachments.map((row) => row.storageKey), ...media.map((row) => row.mediaKey!)];
}

/** Removes what holds these people's addresses but does not hang off their user row. */
async function deleteAddressTraces(
  tx: Prisma.TransactionClient,
  emails: string[],
  phones: string[],
) {
  await tx.invite.deleteMany({
    where: { OR: [{ email: { in: emails } }, { phone: { in: phones } }] },
  });
  await tx.inviteVerification.deleteMany({ where: { address: { in: [...emails, ...phones] } } });
  await tx.verificationToken.deleteMany({ where: { identifier: { in: emails } } });
}

const addressFields = {
  email: true,
  channels: { select: { type: true, address: true } },
} satisfies Prisma.UserSelect;

function addressesOf(
  users: Prisma.UserGetPayload<{ select: typeof addressFields }>[],
): [emails: string[], phones: string[]] {
  const channels = users.flatMap((user) => user.channels);
  const emails = [
    ...users.flatMap((user) => (user.email ? [user.email] : [])),
    ...channels.filter((c) => c.type === "EMAIL").map((c) => c.address),
  ];
  const phones = channels.filter((c) => c.type === "WHATSAPP").map((c) => c.address);
  return [emails, phones];
}

/**
 * Deletes `userId`, at their own request (`actorId` is the same) or by an admin acting on one.
 * Admins cannot erase each other: the role has to be removed first.
 *
 * A trainer takes their relationships with them, and with those the plans, conversations and
 * measurements. A client left with no trainer at all is deleted too, as nothing remains for
 * the account to do; a suspended one is kept, so that this is not a way out of a suspension.
 */
export async function deleteAccount(
  prisma: PrismaClient,
  { files, billing }: DeleteDeps,
  { actorId, userId }: { actorId: string; userId: string },
  now: Date = new Date(),
): Promise<DeleteResult> {
  const self = actorId === userId;
  if (!self) {
    const actor = await prisma.user.count({
      where: { id: actorId, role: "ADMIN", suspendedAt: null },
    });
    if (actor === 0) return "not-allowed";
  }
  const blocked = await checkSubscription(prisma, billing, userId);
  if (blocked) return blocked;

  const { result, keys } = await prisma.$transaction(async (tx) => {
    const none = (result: DeleteResult) => ({ result, keys: [] as string[] });
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { role: true, ...addressFields },
    });
    if (!user) return none("not-found");
    if (user.role === "ADMIN") {
      if (!self) return none("not-allowed");
      const others = await tx.user.count({
        where: { role: "ADMIN", suspendedAt: null, id: { not: userId } },
      });
      if (others === 0) return none("last-admin");
    }

    const keys = await fileKeys(tx, { OR: [{ userId }, { trainer: { userId } }] });
    const clients = await tx.clientProfile.findMany({
      where: { trainer: { userId } },
      select: { userId: true },
    });

    await deleteAddressTraces(tx, ...addressesOf([user]));
    await tx.user.delete({ where: { id: userId } });

    const orphaned: Prisma.UserWhereInput = {
      id: { in: clients.map((client) => client.userId) },
      role: "CLIENT",
      suspendedAt: null,
      clientProfiles: { none: {} },
    };
    const orphans = await tx.user.findMany({ where: orphaned, select: addressFields });
    const [emails] = addressesOf(orphans);
    await tx.verificationToken.deleteMany({ where: { identifier: { in: emails } } });
    await tx.user.deleteMany({ where: orphaned });

    await recordAudit(
      tx,
      { actorId, action: "ACCOUNT_DELETED", targetUserId: userId, detail: user.role },
      now,
    );
    return { result: "deleted" as DeleteResult, keys };
  });

  // Only after the rows are gone, so a failure cannot leave a row that points at nothing.
  await removeBlobs(files, keys);
  return result;
}
