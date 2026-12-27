import { type Adherence, percent, type Tally } from "@/lib/progress/adherence";
import { formatDate } from "@/lib/schedule/local-time";

const describe = (tally: Tally) =>
  tally.due === 0 ? "Nothing due" : `${percent(tally)}% (${tally.done} of ${tally.due})`;

const days = (count: number) => `${count} ${count === 1 ? "day" : "days"}`;

/** The headline numbers and the last few weeks. The bars repeat the text, so are hidden. */
export function AdherenceSummary({ adherence }: { adherence: Adherence }) {
  const figures = [
    ["Current streak", days(adherence.currentStreak)],
    ["Best streak", days(adherence.bestStreak)],
    ["Last 7 days", describe(adherence.last7)],
    ["Last 30 days", describe(adherence.last30)],
  ];
  return (
    <>
      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {figures.map(([label, value]) => (
          <div key={label} className="rounded-xl border border-neutral-300 p-3">
            <dt className="text-xs text-neutral-600">{label}</dt>
            <dd className="mt-1 font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <h3 className="mt-6 text-sm font-medium">By week</h3>
      <ul aria-label="Adherence by week" className="mt-2 space-y-1 text-sm">
        {adherence.weeks.map((week) => (
          <li key={week.monday} className="grid grid-cols-[9rem_1fr_8rem] items-center gap-2">
            <span>{formatDate(week.monday).replace(/^Monday /, "From ")}</span>
            <span aria-hidden="true" className="h-2 rounded bg-neutral-200">
              <span
                className="bg-brand block h-2 rounded"
                style={{ width: `${percent(week) ?? 0}%` }}
              />
            </span>
            <span className="text-right text-neutral-600">{describe(week)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
