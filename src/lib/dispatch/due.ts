/**
 * Queues the plan messages whose time has come. It keeps no lock of its own: any number of runs
 * may overlap, because each step is safe to repeat.
 *
 * - **Charged once:** a `Dispatch` row, unique per date and channel, is written in the same
 *   transaction as the quota charge.
 * - **Sent once:** the queue's idempotency keys (`occurrence:<id>:<channel>`).
 * - **Finished later:** a run that dies between the two leaves `queuedAt` empty, and the next
 *   run queues the messages without charging again.
 *
 * Nothing is queued ahead of its time. A trainer can skip or move only dates still to come, so
 * a date they can still change is never already on the queue.
 */
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { ChannelType } from "@/generated/prisma/enums";
import { sendBlockReason } from "@/lib/consent";
import { enqueuePlanEmail } from "@/lib/messaging/email/plan-email";
import type { LinkConfig } from "@/lib/messaging/email/unsubscribe";
import { enqueuePlanWhatsApp } from "@/lib/messaging/whatsapp/plan-whatsapp";

import { chargeUsage, openUsage, usagePeriod } from "./quota";

/**
 * How late a plan may still be queued, so a few missed runs lose nothing. Older than this and
 * the session is likely over.
 */
export const LATE_LIMIT_MS = 6 * 60 * 60 * 1000;
const PAGE_SIZE = 100;

export type DueSummary = {
  /** Date and channel pairs queued by this run. */
  queued: number;
  /** Not allowed: no consent, opted out, bounced or unverified. */
  blocked: number;
  /** Held back by the trainer's monthly allowance. */
  overQuota: number;
  errors: number;
  /** The longest any date queued by this run had been due. */
  maxLagMs: number;
  /** True if time ran out before every due date was looked at. */
  truncated: boolean;
};

type Candidate = {
  occurrenceId: string;
  channel: { id: string; type: ChannelType };
  trainerId: string;
  clientProfileId: string;
  quota: number;
  units: number;
  dispatchId: string | null;
  startsAt: Date;
};

type Options = {
  links: LinkConfig;
  now: () => Date;
  deadline: Date;
  pageSize?: number;
};

const select = {
  id: true,
  startsAt: true,
  dispatches: { select: { id: true, channel: true, queuedAt: true } },
  session: {
    select: {
      _count: { select: { attachments: true } },
      plan: {
        select: {
          clientProfile: {
            select: {
              id: true,
              trainerId: true,
              trainer: { select: { monthlyMessageQuota: true } },
              user: { select: { channels: { select: { id: true, type: true } } } },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.OccurrenceSelect;

type Due = Prisma.OccurrenceGetPayload<{ select: typeof select }>;

/** One per channel the client has, less those already finished. */
function candidates({ id, startsAt, dispatches, session }: Due): Candidate[] {
  const { clientProfile } = session.plan;
  return clientProfile.user.channels.flatMap((channel) => {
    const dispatch = dispatches.find((d) => d.channel === channel.type);
    if (dispatch?.queuedAt) return [];
    return {
      occurrenceId: id,
      channel,
      trainerId: clientProfile.trainerId,
      clientProfileId: clientProfile.id,
      quota: clientProfile.trainer.monthlyMessageQuota,
      // WhatsApp sends each file as a message of its own; email links to them.
      units: channel.type === "WHATSAPP" ? 1 + session._count.attachments : 1,
      dispatchId: dispatch?.id ?? null,
      startsAt,
    };
  });
}

/** Charges the allowance and records the claim, both or neither. */
async function claim(
  prisma: PrismaClient,
  { occurrenceId, channel, trainerId, units, quota }: Candidate,
  now: Date,
): Promise<{ id: string } | "over-quota" | "taken"> {
  const period = usagePeriod(now);
  await openUsage(prisma, trainerId, period);
  const where = { occurrenceId_channel: { occurrenceId, channel: channel.type } };
  try {
    return await prisma.$transaction(async (tx) => {
      if (!(await chargeUsage(tx, { trainerId, period, units }, quota))) return "over-quota";
      return tx.dispatch.create({
        data: { occurrenceId, channel: channel.type, trainerId, period, units, createdAt: now },
        select: { id: true },
      });
    });
  } catch (error) {
    // Another run claimed it first; its charge stands and this one was rolled back.
    if ((error as { code?: string }).code !== "P2002") throw error;
    const winner = await prisma.dispatch.findUnique({ where, select: { id: true } });
    if (!winner) throw error;
    return "taken";
  }
}

/** Gives the units back for a date that turned out to have nothing to send. */
async function refund(prisma: PrismaClient, dispatchId: string) {
  await prisma.$transaction(async (tx) => {
    const found = await tx.dispatch.findUnique({ where: { id: dispatchId } });
    if (!found) return;
    const { count } = await tx.dispatch.deleteMany({ where: { id: dispatchId, queuedAt: null } });
    if (count === 0) return;
    const { trainerId, period, units } = found;
    await tx.messageUsage.updateMany({
      where: { trainerId, period },
      data: { used: { decrement: units } },
    });
  });
}

async function dispatchOne(
  prisma: PrismaClient,
  candidate: Candidate,
  { links, now }: Options,
  summary: DueSummary,
) {
  const { occurrenceId, channel, trainerId, clientProfileId, startsAt } = candidate;
  let { dispatchId } = candidate;

  if (!dispatchId) {
    // Asked first so that a client who has opted out costs nothing.
    if (await sendBlockReason(prisma, { clientProfileId, channelId: channel.id })) {
      summary.blocked += 1;
      return;
    }
    const claimed = await claim(prisma, candidate, now());
    if (claimed === "over-quota") {
      summary.overQuota += 1;
      return;
    }
    // The run that won is queueing it now. If it dies, a later run finishes the job.
    if (claimed === "taken") return;
    dispatchId = claimed.id;
  }

  const at = now();
  const result =
    channel.type === "EMAIL"
      ? await enqueuePlanEmail(prisma, trainerId, occurrenceId, links, at)
      : // Backdated by a second so that the files, queued to follow, are due in this run.
        await enqueuePlanWhatsApp(prisma, trainerId, occurrenceId, new Date(at.getTime() - 1000));

  // A key conflict means the content changed between two overlapping runs. The next one settles
  // it, so the charge stays where it is.
  if (result.outcome === "key-conflict") return;
  if (result.outcome !== "queued" && result.outcome !== "duplicate") {
    if (result.outcome === "blocked") summary.blocked += 1;
    await refund(prisma, dispatchId);
    return;
  }
  const { count } = await prisma.dispatch.updateMany({
    where: { id: dispatchId, queuedAt: null },
    data: { queuedAt: at },
  });
  if (count === 1) {
    summary.queued += 1;
    summary.maxLagMs = Math.max(summary.maxLagMs, at.getTime() - startsAt.getTime());
  }
}

export async function queueDuePlans(prisma: PrismaClient, options: Options): Promise<DueSummary> {
  const { now, deadline, pageSize = PAGE_SIZE } = options;
  const summary: DueSummary = {
    queued: 0,
    blocked: 0,
    overQuota: 0,
    errors: 0,
    maxLagMs: 0,
    truncated: false,
  };
  const until = now();
  const since = new Date(until.getTime() - LATE_LIMIT_MS);
  let after: { startsAt: Date; id: string } | null = null;

  // Paged by (startsAt, id), so dates with nothing to do cannot crowd out those behind them.
  for (;;) {
    const page: Due[] = await prisma.occurrence.findMany({
      where: {
        status: "SCHEDULED",
        startsAt: { gt: since, lte: until },
        ...(after && {
          OR: [
            { startsAt: { gt: after.startsAt } },
            { startsAt: after.startsAt, id: { gt: after.id } },
          ],
        }),
      },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      take: pageSize,
      select,
    });

    for (const candidate of page.flatMap(candidates)) {
      if (now() >= deadline) return { ...summary, truncated: true };
      try {
        await dispatchOne(prisma, candidate, options, summary);
      } catch (error) {
        summary.errors += 1;
        // The class and ids only: an error's message can quote health details.
        console.error(
          `[dispatch] occurrence ${candidate.occurrenceId} failed (${(error as Error).name})`,
        );
      }
    }
    if (page.length < pageSize) return summary;
    after = page[page.length - 1]!;
  }
}
