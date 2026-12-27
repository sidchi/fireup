import { describeChange, formatTenths, type MetricSeries } from "@/lib/progress/measurements";
import { formatDate } from "@/lib/schedule/local-time";

const WIDTH = 120;
const HEIGHT = 32;

/** The shape of the values over time, evenly spaced. The numbers are in the list below it. */
function Sparkline({ values }: { values: number[] }) {
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const points = values.map(
    (value, index) =>
      `${(index / (values.length - 1)) * WIDTH},${HEIGHT - ((value - min) / span) * HEIGHT}`,
  );
  return (
    <svg
      aria-hidden="true"
      viewBox={`-2 -2 ${WIDTH + 4} ${HEIGHT + 4}`}
      className="h-9 w-32 shrink-0"
    >
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function MeasurementHistory({
  series,
  viewer,
  action,
}: {
  series: MetricSeries[];
  /** Decides whose entries can be deleted here; the server checks it again. */
  viewer: "CLIENT" | "TRAINER";
  action: (data: FormData) => Promise<void>;
}) {
  if (series.length === 0) return <p className="mt-2 text-sm">No measurements yet.</p>;
  return (
    <>
      {series.map((entry) => {
        const { metric, label, unit, points } = entry;
        const latest = points.at(-1)!;
        return (
          <section key={metric} aria-label={label} className="mt-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="font-medium">{label}</h3>
                <p className="text-sm">
                  {formatTenths(latest.valueTenths)} {unit}
                  {points.length > 1 &&
                    ` · ${describeChange(entry)} since ${formatDate(points[0]!.date)}`}
                </p>
              </div>
              {points.length > 1 && <Sparkline values={points.map((p) => p.valueTenths)} />}
            </div>
            <details className="mt-1 text-sm">
              <summary>All entries ({points.length})</summary>
              <ul className="mt-1 divide-y divide-neutral-200">
                {[...points].reverse().map((point) => (
                  <li key={point.id} className="flex items-center justify-between gap-4 py-1">
                    <span>
                      {point.date}: {formatTenths(point.valueTenths)} {unit}
                      {point.recordedBy !== viewer &&
                        (viewer === "CLIENT" ? " (by your trainer)" : " (by the client)")}
                    </span>
                    {(viewer === "CLIENT" || point.recordedBy === "TRAINER") && (
                      <form action={action}>
                        <input type="hidden" name="id" value={point.id} />
                        <button type="submit" className="text-red-700 underline">
                          Delete
                          <span className="sr-only">
                            {" "}
                            {label} on {point.date}
                          </span>
                        </button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          </section>
        );
      })}
    </>
  );
}
