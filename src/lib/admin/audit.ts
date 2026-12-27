/** The record of what admins did. Written only, never updated or deleted by the app. */
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { AuditAction } from "@/generated/prisma/enums";
import { BILLING_ACTOR } from "@/lib/billing/actor";

export type AuditEntry = {
  actorId: string;
  action: AuditAction;
  targetUserId: string;
  /** Machine-made only: never names, addresses, typed text or anything about health. */
  detail?: string;
};

/**
 * Takes the transaction that makes the change, so there is no change without its record and
 * no record of a change that did not happen.
 */
export async function recordAudit(tx: Prisma.TransactionClient, entry: AuditEntry, now: Date) {
  await tx.auditEvent.create({ data: { ...entry, createdAt: now } });
}

export const AUDIT_PAGE_SIZE = 50;

/** Newest first. `page` starts at 1. Ids of deleted accounts stay, without a name. */
export async function listAudit(prisma: PrismaClient, page = 1) {
  const rows = await prisma.auditEvent.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * AUDIT_PAGE_SIZE,
    take: AUDIT_PAGE_SIZE + 1,
  });
  const events = rows.slice(0, AUDIT_PAGE_SIZE);
  const ids = [...new Set(events.flatMap((event) => [event.actorId, event.targetUserId]))];
  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true },
  });
  const names = new Map(users.map((user) => [user.id, user.name]));
  return {
    events: events.map((event) => ({
      ...event,
      actorName: event.actorId === BILLING_ACTOR ? "Billing" : (names.get(event.actorId) ?? null),
      targetName: names.get(event.targetUserId) ?? null,
    })),
    hasMore: rows.length > AUDIT_PAGE_SIZE,
  };
}
