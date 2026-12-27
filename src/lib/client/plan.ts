/**
 * The client's side of their plans. A person can be a client of several trainers, so everything
 * here spans their `ClientProfile`s.
 *
 * Every function takes the signed-in user's own id, never one from the request, and puts it in
 * the query: another client's date looks exactly like one that does not exist.
 */
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { SessionItemKind } from "@/generated/prisma/enums";
import { addDays, toInstant, toLocal } from "@/lib/schedule/local-time";

/** How far back a client may tick off, or untick, a session. */
export const DONE_WINDOW_DAYS = 7;
export const HISTORY_DAYS = 30;
const HISTORY_LIMIT = 100;

export type PlanEntry = {
  id: string;
  startsAt: Date;
  done: boolean;
  title: string;
  trainer: string;
};

export type TodayEntry = PlanEntry & {
  sessionId: string;
  clientProfileId: string;
  items: {
    id: string;
    kind: SessionItemKind;
    title: string;
    details: string | null;
    videoUrl: string | null;
  }[];
  files: { id: string; fileName: string }[];
};

export type HistoryEntry = PlanEntry & {
  /** Still recent enough to tick or untick. */
  canChange: boolean;
};

export type ClientPlan = {
  timeZone: string;
  /** Today's date where the client is, "YYYY-MM-DD". */
  date: string;
  /** When "today" stops being today. */
  endOfDay: Date;
  today: TodayEntry[];
  /** The first date after today. */
  next: PlanEntry | null;
  history: HistoryEntry[];
  trainers: { clientProfileId: string; name: string }[];
};

/** Midnights around today, in the client's zone. */
function dayBounds(timeZone: string, now: Date) {
  const { date } = toLocal(now, timeZone);
  const midnight = (offset: number) => toInstant(addDays(date, offset), 0, timeZone);
  return {
    date,
    start: midnight(0),
    end: midnight(1),
    changeableFrom: midnight(-DONE_WINDOW_DAYS),
    historyFrom: midnight(-HISTORY_DAYS),
  };
}

const ownDates = (userId: string): Prisma.OccurrenceWhereInput => ({
  status: { not: "SKIPPED" },
  session: { plan: { clientProfile: { userId } } },
});

const summary = {
  id: true,
  startsAt: true,
  status: true,
  session: {
    select: {
      title: true,
      plan: {
        select: { clientProfile: { select: { trainer: { select: { businessName: true } } } } },
      },
    },
  },
} as const;

type SummaryRow = Prisma.OccurrenceGetPayload<{ select: typeof summary }>;

const toEntry = ({ id, startsAt, status, session }: SummaryRow): PlanEntry => ({
  id,
  startsAt,
  done: status === "COMPLETED",
  title: session.title,
  trainer: session.plan.clientProfile.trainer.businessName,
});

export async function getClientPlan(
  prisma: PrismaClient,
  userId: string,
  now: Date = new Date(),
): Promise<ClientPlan> {
  const { timeZone } = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { timeZone: true },
  });
  const day = dayBounds(timeZone, now);
  const oldestFirst: Prisma.OccurrenceOrderByWithRelationInput[] = [
    { startsAt: "asc" },
    { id: "asc" },
  ];

  const [today, next, past, profiles] = await Promise.all([
    prisma.occurrence.findMany({
      where: { ...ownDates(userId), startsAt: { gte: day.start, lt: day.end } },
      orderBy: oldestFirst,
      include: {
        session: {
          include: {
            items: { orderBy: { position: "asc" } },
            attachments: {
              orderBy: [{ createdAt: "asc" }, { id: "asc" }],
              select: { id: true, fileName: true },
            },
            plan: { include: { clientProfile: { include: { trainer: true } } } },
          },
        },
      },
    }),
    prisma.occurrence.findFirst({
      where: { ...ownDates(userId), startsAt: { gte: day.end } },
      orderBy: oldestFirst,
      select: summary,
    }),
    prisma.occurrence.findMany({
      where: { ...ownDates(userId), startsAt: { gte: day.historyFrom, lt: day.start } },
      orderBy: [{ startsAt: "desc" }, { id: "desc" }],
      take: HISTORY_LIMIT,
      select: summary,
    }),
    prisma.clientProfile.findMany({
      where: { userId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, trainer: { select: { businessName: true } } },
    }),
  ]);

  return {
    timeZone,
    date: day.date,
    endOfDay: day.end,
    today: today.map((occurrence) => {
      const { session } = occurrence;
      return {
        ...toEntry(occurrence),
        sessionId: session.id,
        clientProfileId: session.plan.clientProfileId,
        items: session.items.map(({ id, kind, title, details, videoUrl }) => ({
          id,
          kind,
          title,
          details,
          videoUrl,
        })),
        files: session.attachments,
      };
    }),
    next: next && toEntry(next),
    history: past.map((occurrence) => ({
      ...toEntry(occurrence),
      canChange: occurrence.startsAt >= day.changeableFrom,
    })),
    trainers: profiles.map(({ id, trainer }) => ({
      clientProfileId: id,
      name: trainer.businessName,
    })),
  };
}

/**
 * Ticks a session off, or takes the tick back. Only today's and the last week's: a later date has
 * not happened, and marking it would also stop the dispatcher sending it. False if nothing
 * changed, which includes a date that is not this client's.
 */
export async function setDone(
  prisma: PrismaClient,
  userId: string,
  occurrenceId: string,
  done: boolean,
  now: Date = new Date(),
): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { timeZone: true } });
  if (!user) return false;
  const day = dayBounds(user.timeZone, now);
  const { count } = await prisma.occurrence.updateMany({
    where: {
      id: occurrenceId,
      session: { plan: { clientProfile: { userId } } },
      startsAt: { gte: day.changeableFrom, lt: day.end },
      // Never a skipped date, and a double tap keeps the first time.
      status: done ? "SCHEDULED" : "COMPLETED",
    },
    data: { status: done ? "COMPLETED" : "SCHEDULED", completedAt: done ? now : null },
  });
  return count > 0;
}
