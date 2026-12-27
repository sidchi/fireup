import { formatInstant } from "@/lib/schedule/local-time";

const CONTROL = "rounded-lg border border-neutral-300 px-2 py-1 text-base";

/** Each date with skip, restore and move, as plain forms so they work before hydration. */
export function UpcomingDates({
  sessionId,
  timeZone,
  dates,
  action,
}: {
  sessionId: string;
  timeZone: string;
  dates: { id: string; startsAt: Date; status: string; moved: boolean }[];
  action: (data: FormData) => Promise<void>;
}) {
  const hidden = (occurrenceId: string) => (
    <>
      {/* Not "id": that name would shadow form.id, and React then drops the clicked button. */}
      <input type="hidden" name="sessionId" value={sessionId} />
      <input type="hidden" name="occurrenceId" value={occurrenceId} />
    </>
  );
  return (
    <ul aria-label="Upcoming dates" className="mt-2 divide-y divide-neutral-200">
      {dates.map(({ id, startsAt, status, moved }) => {
        const when = formatInstant(startsAt, timeZone);
        const skipped = status === "SKIPPED";
        const done = status === "COMPLETED";
        return (
          <li key={id} className="py-2">
            <div className="flex items-center justify-between gap-4">
              <p className={skipped ? "text-neutral-500 line-through" : "font-medium"}>{when}</p>
              <p className="text-sm text-neutral-600">
                {skipped ? "Skipped" : done ? "Done" : moved ? "Moved" : ""}
              </p>
              {!done && (
                <form action={action} className="ml-auto text-sm">
                  {hidden(id)}
                  <button
                    type="submit"
                    name="change"
                    value={skipped ? "restore" : "skip"}
                    className="underline"
                  >
                    {skipped ? "Restore" : "Skip"}
                    <span className="sr-only"> {when}</span>
                  </button>
                </form>
              )}
            </div>
            {!skipped && !done && (
              <details className="text-sm">
                <summary className="cursor-pointer underline">
                  Move<span className="sr-only"> {when}</span>
                </summary>
                <form action={action} className="mt-2 flex flex-wrap items-end gap-2">
                  {hidden(id)}
                  <label>
                    New date
                    <input type="date" name="date" required className={`${CONTROL} block`} />
                  </label>
                  <label>
                    New time
                    <input type="time" name="time" required className={`${CONTROL} block`} />
                  </label>
                  <button type="submit" name="change" value="move" className="underline">
                    Move to this time
                  </button>
                </form>
              </details>
            )}
          </li>
        );
      })}
    </ul>
  );
}
