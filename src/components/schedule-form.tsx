"use client";

import { useActionState } from "react";

import type { ScheduleFormState } from "@/app/trainer/sessions/actions";
import { MAX_INTERVAL_WEEKS, weekdayField } from "@/lib/schedule/forms";
import { WEEKDAYS } from "@/lib/trainer/business-hours";
import type { FormValues } from "@/lib/trainer/profile-form";

import { useManualSubmit } from "./use-manual-submit";

const CONTROL = "mt-1 block w-full rounded-lg border border-neutral-300 px-3 py-2 text-base";

export function ScheduleForm({
  action,
  sessionId,
  initialValues,
}: {
  action: (state: ScheduleFormState, data: FormData) => Promise<ScheduleFormState>;
  sessionId: string;
  initialValues: FormValues;
}) {
  const [state, formAction, pending] = useActionState(action, {
    values: null,
    errors: {},
    saved: false,
  });
  const onSubmit = useManualSubmit(formAction);
  const values = state.values ?? initialValues;
  const { errors } = state;

  const describe = (name: string) => ({
    name,
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `schedule-${name}-error` : undefined,
  });
  const error = (name: string) =>
    errors[name] && (
      <span id={`schedule-${name}-error`} className="mt-1 block text-sm text-red-700">
        {errors[name]}
      </span>
    );
  const input = (name: string, label: string, type: "date" | "time") => (
    <div>
      <label className="block text-sm font-medium">
        {label}
        <input
          {...describe(name)}
          type={type}
          defaultValue={values[name] ?? ""}
          className={CONTROL}
        />
      </label>
      {error(name)}
    </div>
  );

  return (
    <form
      aria-label="Schedule"
      action={formAction}
      onSubmit={onSubmit}
      noValidate
      className="mt-2 space-y-4"
    >
      <input type="hidden" name="id" value={sessionId} />
      {errors.form && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
          {errors.form}
        </p>
      )}
      <div>
        <label className="block text-sm font-medium">
          How often
          <select
            {...describe("frequency")}
            defaultValue={values.frequency ?? "ONCE"}
            className={CONTROL}
          >
            <option value="ONCE">Once</option>
            <option value="WEEKLY">Weekly</option>
          </select>
        </label>
        {error("frequency")}
      </div>
      <div className="grid grid-cols-2 gap-4">
        {input("date", "Start date", "date")}
        {input("time", "Time", "time")}
      </div>

      <fieldset className="space-y-3 rounded-lg border border-neutral-200 p-3">
        <legend className="px-1 text-sm font-medium">For weekly sessions</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {WEEKDAYS.map((day, index) => (
            <label key={day} className="flex items-center gap-1 text-sm">
              <input
                type="checkbox"
                name={weekdayField(index + 1)}
                defaultChecked={Boolean(values[weekdayField(index + 1)])}
              />
              {day}
            </label>
          ))}
        </div>
        <div>
          <label className="block text-sm font-medium">
            Every
            <select
              {...describe("intervalWeeks")}
              defaultValue={values.intervalWeeks ?? "1"}
              className={CONTROL}
            >
              {Array.from({ length: MAX_INTERVAL_WEEKS }, (_, i) => i + 1).map((weeks) => (
                <option key={weeks} value={weeks}>
                  {weeks === 1 ? "week" : `${weeks} weeks`}
                </option>
              ))}
            </select>
          </label>
          {error("intervalWeeks")}
        </div>
        {input("untilDate", "Last date (optional)", "date")}
      </fieldset>

      {state.saved && (
        <p role="status" className="text-sm text-green-800">
          Schedule saved.
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="bg-brand rounded-lg px-4 py-2 font-semibold text-white disabled:opacity-60"
      >
        {pending ? "Saving…" : "Save schedule"}
      </button>
    </form>
  );
}
