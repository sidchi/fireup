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
 * - **The WhatsApp window is judged at send time:** free-form text inside it, the stored
 *   template outside it. A message with neither option open fails.
 */
import { randomUUID } from "node:crypto";

import type { Message, PrismaClient } from "@/generated/prisma/client";
import type { ChannelType, MessageStatus } from "@/generated/prisma/enums";
import { sendBlockReason } from "@/lib/consent";
import type { FileStore } from "@/lib/files/store";

import {
  type ChannelProvider,
  type ChannelProviders,
  type MediaFile,
  ProviderError,
  type TemplateUse,
} from "./provider";
import { TEMPLATE_LANGUAGE } from "./whatsapp/templates";
import { isWindowOpen } from "./whatsapp/window";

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
  /** Where the files sent over WhatsApp are read from. */
  files: FileStore;
  /** Handle only these messages (still only if due): for sending one without draining the queue. */
  only?: string[];
  /** Most messages to handle in this run. */
  limit?: number;
  /** Claim nothing more from this moment on: for a caller with limited time to run. */
  deadline?: Date;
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

async function claimNext(
  prisma: PrismaClient,
  now: Date,
  only: string[] | undefined,
): Promise<Claim | null> {
  for (;;) {
    const found = await prisma.message.findFirst({
      where: {
        ...(only && { id: { in: only } }),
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

/** Where one message is going, and what the channel says about how it may go. */
type Destination = {
  type: ChannelType;
  address: string;
  lastInboundAt: Date | null;
  unsubscribeUrl: string | null;
};

/** The template to send instead of the body: only for WhatsApp with the window closed. */
function templateFor(message: Message, to: Destination, now: Date): TemplateUse | null {
  if (to.type !== "WHATSAPP" || isWindowOpen(to.lastInboundAt, now)) return null;
  // Meta would refuse free-form text now, so without a template there is nothing to send.
  if (!message.templateName) throw new ProviderError("permanent", "window-closed");
  return {
    name: message.templateName,
    language: TEMPLATE_LANGUAGE,
    params: JSON.parse(message.templateParams ?? "[]") as string[],
  };
}

async function readMedia(
  prisma: PrismaClient,
  files: FileStore,
  attachmentId: string | null,
): Promise<MediaFile | null> {
  if (!attachmentId) return null;
  // Nothing has been sent yet, so a storage or database hiccup is safe to retry.
  const unavailable = () => new ProviderError("transient", "media-unavailable");
  let found;
  try {
    const attachment = await prisma.attachment.findUnique({ where: { id: attachmentId } });
    const stored = attachment && (await files.get(attachment.storageKey));
    found = stored && {
      bytes: new Uint8Array(await new Response(stored).arrayBuffer()),
      contentType: attachment.contentType,
      fileName: attachment.fileName,
    };
  } catch {
    throw unavailable();
  }
  if (!found) throw new ProviderError("permanent", "media-gone");
  return found;
}

async function deliver(
  prisma: PrismaClient,
  claim: Claim,
  provider: ChannelProvider,
  to: Destination,
  { now, random, files }: Required<Pick<WorkerOptions, "now" | "random" | "files">>,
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
    const template = templateFor(message, to, now());
    const media = await readMedia(prisma, files, message.mediaAttachmentId);
    ({ providerMessageId } = await provider.send({
      idempotencyKey: message.idempotencyKey,
      to: to.address,
      subject: message.subject,
      body: message.body,
      html: message.html,
      unsubscribeUrl: to.unsubscribeUrl,
      template,
      media,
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
  const { providers, unsubscribeUrl, files, only, deadline, limit = DEFAULT_LIMIT } = options;
  const { now = () => new Date(), random = Math.random } = options;
  const summary: RunSummary = { sent: 0, retried: 0, failed: 0, dead: 0, blocked: 0 };
  for (let handled = 0; handled < limit; handled += 1) {
    if (deadline && now() >= deadline) break;
    const claim = await claimNext(prisma, now(), only);
    if (!claim) break;
    const channel = await prisma.channel.findUniqueOrThrow({
      where: { id: claim.message.channelId },
      select: { type: true, address: true, lastInboundAt: true },
    });
    const to = {
      ...channel,
      unsubscribeUrl: channel.type === "EMAIL" ? unsubscribeUrl(claim.message.channelId) : null,
    };
    const provider = providers[channel.type];
    const outcome = await deliver(prisma, claim, provider, to, { now, random, files });
    summary[outcome] += 1;
  }
  return summary;
}
