import type { Metadata } from "next";
import Link from "next/link";

import { AreaShell } from "@/components/area-shell";
import { getPrisma } from "@/lib/db";
import {
  addDays,
  formatDate,
  formatInstant,
  formatTimeOfDay,
  isLocalDate,
  mondayOf,
  toLocal,
} from "@/lib/schedule/local-time";
import { dayOf, extendSchedules, listWeek } from "@/lib/schedule/schedules";
import { requireTrainerProfile } from "@/lib/trainer/require-profile";

export const metadata: Metadata = { title: "Calendar" };

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string; client?: string }>;
}) {
  const [{ week, client }, profile] = await Promise.all([
    searchParams,
    requireTrainerProfile("/trainer/calendar"),
  ]);
  const prisma = getPrisma();
  const now = new Date();
  // The dispatcher does this on a timer; doing it here too keeps the page right between runs.
  await extendSchedules(prisma, profile.id, now);

  const timeZone = profile.user.timeZone;
  const today = toLocal(now, timeZone).date;
  const monday = mondayOf(typeof week === "string" && isLocalDate(week) ? week : today);
  const nextMonday = addDays(monday, 7);
  const clientId = typeof client === "string" && client ? client : undefined;
  const dates = await listWeek(prisma, profile.id, { monday, nextMonday, timeZone }, clientId);

  const link = (target: string) => ({
    pathname: "/trainer/calendar",
    query: { week: target, ...(clientId && { client: clientId }) },
  });

  return (
    <AreaShell title="Calendar" userName={profile.user.name}>
      <p className="text-sm">
        Week of {formatDate(monday)}, in your time ({timeZone}).
      </p>
      <nav aria-label="Weeks" className="mt-2 flex gap-4 text-sm">
        <Link href={link(addDays(monday, -7))} className="underline">
          Previous week
        </Link>
        <Link href={link(mondayOf(today))} className="underline">
          This week
        </Link>
        <Link href={link(nextMonday)} className="underline">
          Next week
        </Link>
        {clientId && (
          <Link
            href={{ pathname: "/trainer/calendar", query: { week: monday } }}
            className="underline"
          >
            All clients
          </Link>
        )}
      </nav>

      <ol className="mt-4 divide-y divide-neutral-200">
        {Array.from({ length: 7 }, (_, offset) => addDays(monday, offset)).map((day) => {
          const onDay = dates.filter((date) => dayOf(date.startsAt, timeZone) === day);
          return (
            <li key={day} aria-label={formatDate(day)} className="py-2">
              <h2 className={day === today ? "text-brand font-bold" : "font-semibold"}>
                {formatDate(day)}
                {day === today && " (today)"}
              </h2>
              {onDay.length === 0 && <p className="text-sm text-neutral-500">Nothing</p>}
              <ul>
                {onDay.map(({ id, startsAt, status, session }) => {
                  const { user } = session.plan.clientProfile;
                  const theirZone = session.schedule?.timeZone ?? user.timeZone;
                  const skipped = status === "SKIPPED";
                  return (
                    <li key={id} className="py-1">
                      <span className="tabular-nums">
                        {formatTimeOfDay(toLocal(startsAt, timeZone).minute)}
                      </span>{" "}
                      <Link
                        href={`/trainer/sessions/${session.id}`}
                        className={skipped ? "line-through" : "underline"}
                      >
                        {session.title} · {user.name}
                      </Link>
                      {skipped && <span className="text-sm"> Skipped</span>}
                      {status === "COMPLETED" && <span className="text-sm"> Done</span>}
                      {theirZone !== timeZone && (
                        <p className="text-sm text-neutral-600">
                          {formatInstant(startsAt, theirZone)} for them ({theirZone})
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ol>
    </AreaShell>
  );
}
