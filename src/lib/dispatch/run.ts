/** One pass of the dispatcher: everything that has to happen on a timer. */
import { randomUUID } from "node:crypto";

import type { PrismaClient } from "@/generated/prisma/client";
import type { FileStore } from "@/lib/files/store";
import type { LinkConfig } from "@/lib/messaging/email/unsubscribe";
import { unsubscribeLinks } from "@/lib/messaging/email/unsubscribe";
import type { ChannelProviders } from "@/lib/messaging/provider";
import {
  fetchReplyMedia,
  type MediaSource,
  type MediaSummary,
} from "@/lib/messaging/whatsapp/media";
import { type RunSummary, runDueMessages } from "@/lib/messaging/worker";
import { purgeExpired, type PurgeSummary } from "@/lib/privacy/retention";
import { pushDuePlans } from "@/lib/push/notify";
import type { PushSender } from "@/lib/push/sender";
import { consumeRateLimit } from "@/lib/rate-limit";
import { extendAllSchedules } from "@/lib/schedule/schedules";

import { type DueSummary, LATE_LIMIT_MS, queueDuePlans } from "./due";

/** Time budgets from the start of a run, inside the route's 60 second limit. */
export const QUEUE_BUDGET_MS = 25_000;
export const SEND_BUDGET_MS = 40_000;
export const PUSH_BUDGET_MS = 45_000;
export const FILES_BUDGET_MS = 50_000;
/** The eight-week window does not need moving every few minutes. */
const EXTEND_EVERY_MS = 60 * 60 * 1000;
const PURGE_EVERY_MS = 24 * 60 * 60 * 1000;

export type DispatchDeps = {
  links: LinkConfig;
  providers: ChannelProviders;
  files: FileStore;
  /** Null without WhatsApp credentials: client files stay waiting. */
  media: MediaSource | null;
  /** Null or absent where push is not configured. */
  push?: PushSender | null;
  now?: () => Date;
};

export type DispatchSummary = {
  runId: string;
  durationMs: number;
  due: DueSummary | null;
  sent: RunSummary | null;
  /** Messages still on the queue after this run, including those waiting to be retried. */
  waiting: number | null;
  /** Null when the window was moved recently enough. */
  datesAdded: number | null;
  files: MediaSummary | null;
  /** Devices told that a plan is due. Null where push is not configured. */
  pushed: number | null;
  /** Null when the retention purge has already run today. */
  purged: PurgeSummary | null;
  /** Phases that threw. The others still ran. */
  failed: string[];
};

/** Counts, ids and durations only, so the result is safe to log and to return. */
export async function runDispatch(
  prisma: PrismaClient,
  { links, providers, files, media, push, now = () => new Date() }: DispatchDeps,
): Promise<DispatchSummary> {
  const runId = randomUUID();
  const started = now();
  const after = (ms: number) => new Date(started.getTime() + ms);
  const failed: string[] = [];

  const phase = async <T>(name: string, run: () => Promise<T>): Promise<T | null> => {
    try {
      return await run();
    } catch (error) {
      failed.push(name);
      console.error(`[dispatch] ${runId} ${name} failed (${(error as Error).name})`);
      return null;
    }
  };

  const due = await phase("queue", () =>
    queueDuePlans(prisma, { links, now, deadline: after(QUEUE_BUDGET_MS) }),
  );
  const sent = await phase("send", () =>
    runDueMessages(prisma, {
      providers,
      files,
      unsubscribeUrl: (channelId) => unsubscribeLinks(links, channelId).oneClick,
      limit: 1000,
      deadline: after(SEND_BUDGET_MS),
      now,
    }),
  );
  const pushed = push
    ? await phase("push", () => {
        const since = new Date(started.getTime() - LATE_LIMIT_MS);
        return pushDuePlans(prisma, push, { since, now, deadline: after(PUSH_BUDGET_MS) });
      })
    : null;
  const datesAdded = await phase("extend", async () => {
    const hourly = { scope: "dispatch-extend", subject: "all", limit: 1 };
    const first = await consumeRateLimit(prisma, { ...hourly, windowMs: EXTEND_EVERY_MS }, started);
    return first ? extendAllSchedules(prisma, started) : null;
  });
  const purged = await phase("retention", async () => {
    const daily = { scope: "dispatch-retention", subject: "all", limit: 1 };
    const first = await consumeRateLimit(prisma, { ...daily, windowMs: PURGE_EVERY_MS }, started);
    return first ? purgeExpired(prisma, files, started) : null;
  });
  // Last: downloads are the slowest step, and safe to be cut off and repeated.
  const downloaded = media
    ? await phase("files", () => {
        const deadline = after(FILES_BUDGET_MS);
        return fetchReplyMedia(prisma, files, media, undefined, () => now() < deadline);
      })
    : null;
  const waiting = await phase("count", () =>
    prisma.message.count({ where: { status: { in: ["QUEUED", "SENDING"] } } }),
  );

  return {
    runId,
    durationMs: now().getTime() - started.getTime(),
    due,
    sent,
    waiting,
    datesAdded,
    files: downloaded,
    pushed,
    purged,
    failed,
  };
}
