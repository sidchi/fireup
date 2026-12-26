import { changeOccurrence, removeSchedule, submitSchedule } from "@/app/trainer/sessions/actions";
import { weekdayField } from "@/lib/schedule/forms";
import { formatDate, formatTimeOfDay } from "@/lib/schedule/local-time";
import { weekdayBit } from "@/lib/schedule/rule";
import type { findSchedule } from "@/lib/schedule/schedules";
import { WEEKDAYS } from "@/lib/trainer/business-hours";
import type { FormValues } from "@/lib/trainer/profile-form";

import { DeleteButton } from "./delete-button";
import { ScheduleForm } from "./schedule-form";
import { UpcomingDates } from "./upcoming-dates";

type Schedule = NonNullable<Awaited<ReturnType<typeof findSchedule>>>;

const SHOWN = 8;

const chosenDays = (mask: number) =>
  WEEKDAYS.map((name, index) => ({ name, day: index + 1 })).filter(
    ({ day }) => mask & weekdayBit(day),
  );

function summary({ rule, upcoming }: Schedule): string {
  if (!rule) {
    return upcoming.length > 0
      ? "Scheduled for the dates below."
      : "Draft: not scheduled, so nothing is sent yet.";
  }
  const time = formatTimeOfDay(rule.minute);
  if (rule.frequency === "ONCE") return `Once, ${formatDate(rule.startDate)} at ${time}.`;
  const every = rule.intervalWeeks === 1 ? "Weekly" : `Every ${rule.intervalWeeks} weeks`;
  const days = chosenDays(rule.weekdays)
    .map(({ name }) => name)
    .join(", ");
  const until = rule.untilDate ? ` until ${formatDate(rule.untilDate)}` : "";
  return `${every} on ${days} at ${time}${until}.`;
}

function formValuesOf({ rule }: Schedule): FormValues {
  if (!rule) return {};
  return {
    frequency: rule.frequency,
    date: rule.startDate,
    time: formatTimeOfDay(rule.minute),
    intervalWeeks: String(rule.intervalWeeks),
    untilDate: rule.untilDate ?? "",
    ...Object.fromEntries(chosenDays(rule.weekdays).map(({ day }) => [weekdayField(day), "on"])),
  };
}

export function ScheduleSection({
  sessionId,
  schedule,
  failed,
}: {
  sessionId: string;
  schedule: Schedule;
  failed: boolean;
}) {
  const timeZone = schedule.rule?.timeZone ?? schedule.clientTimeZone;
  return (
    <section aria-labelledby="schedule-heading" className="mt-8">
      <h2 id="schedule-heading" className="font-semibold">
        When
      </h2>
      <p className="mt-1">{summary(schedule)}</p>
      <p className="text-sm text-neutral-600">Times are the client&apos;s, in {timeZone}.</p>
      {failed && (
        <p role="alert" className="mt-2 rounded-lg bg-red-50 p-3 text-sm text-red-800">
          That date could not be changed. Only dates still to come can change, and only to a time in
          the future.
        </p>
      )}
      {schedule.upcoming.length > 0 && (
        <UpcomingDates
          sessionId={sessionId}
          timeZone={timeZone}
          dates={schedule.upcoming.slice(0, SHOWN)}
          action={changeOccurrence}
        />
      )}
      {schedule.upcoming.length > SHOWN && (
        <p className="text-sm text-neutral-600">
          And {schedule.upcoming.length - SHOWN} more: see the calendar.
        </p>
      )}
      <ScheduleForm
        action={submitSchedule}
        sessionId={sessionId}
        initialValues={formValuesOf(schedule)}
      />
      {(schedule.rule || schedule.upcoming.length > 0) && (
        <DeleteButton action={removeSchedule} id={sessionId} label="Stop schedule" />
      )}
    </section>
  );
}
