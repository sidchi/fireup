/**
 * Sends what is due on the queue. Any number of workers may run at once: every change of state
 * is a conditional update that only one of them can win.
 *
 * - **Claim:** a due QUEUED message, or a SENDING one whose lease lapsed (its worker died),
 *   becomes SENDING under a new lock token. The claim counts as an attempt.
 * - **Success is a fact:** it is recorded even by a worker that has since lost its lease.
 * - **Failure is only the lease holder's to record.**
 * - **Unknown outcomes** are repeated only through an idempotent provider. Otherwise the
 *   message is dead-lettered: a missing plan can be resent, a duplicate cannot be unsent.
 */
import { randomUUID } from "node:crypto";

import type { Message, PrismaClient } from "@/generated/prisma/client";
import type { MessageStatus } from "@/generated/prisma/enums";
import { sendBlockReason } from "@/lib/consent";

import { type ChannelProvider, type ChannelProviders, ProviderError } from "./provider";

export const MAX_ATTEMPTS = 5;
/** Longer than any adapter's request timeout, so a live worker keeps its message. */
export const LEASE_MS = 60_000;
export const RETRY_BASE_MS = 60_000;
export const RETRY_MAX_MS = 60 * 60_000;
const DEFAULT_LIMIT = 50;

/**
 * Exponential backoff (1, 4, 16, 60 minutes) with jitter over the upper half, so messages that
 * failed together during an outage do not all come back at once.
 */
export function retryDelayMs(attempts: number, random: number): number {
  const ceiling = Math.min(RETRY_BASE_MS * 4 ** (attempts - 1), RETRY_MAX_MS);
  return Math.round(ceiling * (0.5 + random / 2));
}

export type WorkerOptions = {
  providers: ChannelProviders;
  /** The one-click unsubscribe address for an email channel. Required, so no caller forgets it. */
  unsubscribeUrl: (channelId: string) => string;
  /** Most messages to handle in this run. */
  limit?: number;
  now?: () => Date;
  random?: () => number;
};

/** What happened to the messages this run claimed. Counts only: safe to log. */
export type RunSummary = Record<"sent" | "retried" | "failed" | "dead" | "blocked", number>;

type Claim = {
  message: Message;
  token: string;
  /** The previous worker vanished mid-send. */
  recovered: boolean;
};

async function claimNext(prisma: PrismaClient, now: Date): Promise<Claim | null> {
  for (;;) {
    const found = await prisma.message.findFirst({
      where: {
        OR: [
          { status: "QUEUED", nextAttemptAt: { lte: now } },
          { status: "SENDING", lockedUntil: { lt: now } },
        ],
      },
      orderBy: [{ nextAttemptAt: "asc" }, { id: "asc" }],
    });
    if (!found) return null;

    const token = randomUUID();
    const { count } = await prisma.message.updateMany({
      // Unchanged since it was read, or another worker has taken it.
      where: { id: found.id, status: found.status, lockToken: found.lockToken },
      data: {
        status: "SENDING",
        attempts: { increment: 1 },
        lockToken: token,
        lockedUntil: new Date(now.getTime() + LEASE_MS),
      },
    });
    if (count === 1) {
      return {
        message: { ...found, attempts: found.attempts + 1 },
        token,
        recovered: found.status === "SENDING",
      };
    }
  }
}

/** Gives up the claim. Does nothing if another worker has since taken the message. */
async function release(
  prisma: PrismaClient,
  { message, token }: Claim,
  status: MessageStatus,
  lastError: string,
  nextAttemptAt: Date | null = null,
) {
  await prisma.message.updateMany({
    where: { id: message.id, status: "SENDING", lockToken: token },
    data: { status, lastError, nextAttemptAt, lockedUntil: null },
  });
}

async function deliver(
  prisma: PrismaClient,
  claim: Claim,
  provider: ChannelProvider,
  to: { address: string; unsubscribeUrl: string | null },
  { now, random }: Required<Pick<WorkerOptions, "now" | "random">>,
): Promise<keyof RunSummary> {
  const { message, recovered } = claim;
  const giveUp = async (reason: string) => {
    await release(prisma, claim, "DEAD", reason);
    return "dead" as const;
  };

  if (recovered && !provider.idempotent) return giveUp("outcome-unknown");
  if (message.expiresAt && message.expiresAt <= now()) return giveUp("expired");
  if (message.attempts > MAX_ATTEMPTS) return giveUp("attempts-exhausted");

  // Asked again at send time: the client may have sent STOP since this was queued.
  const blocked = await sendBlockReason(prisma, message);
  if (blocked) {
    await release(prisma, claim, "BLOCKED", blocked);
    return "blocked";
  }

  let providerMessageId: string;
  try {
    ({ providerMessageId } = await provider.send({
      idempotencyKey: message.idempotencyKey,
      to: to.address,
      subject: message.subject,
      body: message.body,
      html: message.html,
      unsubscribeUrl: to.unsubscribeUrl,
    }));
  } catch (error) {
    const known = error instanceof ProviderError;
    const kind = known ? error.kind : "unknown";
    const code = known ? error.code : "unexpected-error";
    if (kind === "permanent") {
      await release(prisma, claim, "FAILED", code);
      return "failed";
    }
    if (kind === "unknown" && !provider.idempotent) return giveUp("outcome-unknown");
    if (message.attempts >= MAX_ATTEMPTS) return giveUp(code);
    const next = new Date(now().getTime() + retryDelayMs(message.attempts, random()));
    await release(prisma, claim, "QUEUED", code, next);
    return "retried";
  }

  // No lock token here: the provider has it, whoever holds the lease now.
  await prisma.message.updateMany({
    where: { id: message.id, providerMessageId: null },
    data: {
      status: "SENT",
      providerMessageId,
      sentAt: now(),
      lastError: null,
      nextAttemptAt: null,
      lockedUntil: null,
    },
  });
  return "sent";
}

/**
 * Handles due messages one at a time, so no lease runs while a message waits its turn. A
 * database error stops the run; the lease brings the message back.
 */
export async function runDueMessages(
  prisma: PrismaClient,
  options: WorkerOptions,
): Promise<RunSummary> {
  const { providers, unsubscribeUrl, limit = DEFAULT_LIMIT } = options;
  const { now = () => new Date(), random = Math.random } = options;
  const summary: RunSummary = { sent: 0, retried: 0, failed: 0, dead: 0, blocked: 0 };
  for (let handled = 0; handled < limit; handled += 1) {
    const claim = await claimNext(prisma, now());
    if (!claim) break;
    const channel = await prisma.channel.findUniqueOrThrow({
      where: { id: claim.message.channelId },
      select: { type: true, address: true },
    });
    const to = {
      address: channel.address,
      unsubscribeUrl: channel.type === "EMAIL" ? unsubscribeUrl(claim.message.channelId) : null,
    };
    const outcome = await deliver(prisma, claim, providers[channel.type], to, { now, random });
    summary[outcome] += 1;
  }
  return summary;
}
