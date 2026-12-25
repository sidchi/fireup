"use client";

import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  type FormEvent,
  type ReactNode,
} from "react";

import type { ProfileFormState } from "@/app/trainer/actions";
import { hoursFieldName, INTERVALS_PER_DAY, WEEKDAYS } from "@/lib/trainer/business-hours";
import {
  MAX_NAME_LENGTH,
  MAX_TAGLINE_LENGTH,
  SPECIALTY_LABELS,
  type FormValues,
} from "@/lib/trainer/profile-form";
import { modernTimeZone } from "@/lib/trainer/time-zone";

const INPUT = "mt-1 block w-full rounded-lg border border-neutral-300 px-3 py-2 text-base";
const TIME = "rounded-lg border border-neutral-300 px-2 py-2 text-base";

export function TrainerProfileForm({
  action,
  initialValues,
  timeZones,
  submitLabel,
  detectTimeZone = false,
}: {
  action: (state: ProfileFormState, data: FormData) => Promise<ProfileFormState>;
  initialValues: FormValues;
  timeZones: string[];
  submitLabel: string;
  /** Preselect the browser's zone, for someone who has not chosen one yet. */
  detectTimeZone?: boolean;
}) {
  const [{ values, errors }, formAction, pending] = useActionState(action, {
    values: initialValues,
    errors: {},
  });
  const zone = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    if (!detectTimeZone || !zone.current) return;
    const browser = modernTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    if (timeZones.includes(browser)) zone.current.value = browser;
  }, [detectTimeZone, timeZones]);

  // React resets a form after its `action` runs, which would discard the input being corrected.
  // Submitting by hand avoids that; `action` stays for browsers that have not hydrated.
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => formAction(data));
  }

  const error = (name: string) =>
    errors[name] && (
      <span id={`${name}-error`} className="mt-1 block text-sm font-normal text-red-700">
        {errors[name]}
      </span>
    );
  const invalid = (name: string) =>
    errors[name] ? { "aria-invalid": true, "aria-describedby": `${name}-error` } : {};

  const field = (name: string, label: string, control: ReactNode) => (
    <div>
      <label className="block text-sm font-medium">
        {label}
        {control}
      </label>
      {error(name)}
    </div>
  );

  return (
    <form action={formAction} onSubmit={onSubmit} noValidate className="space-y-5">
      {Object.keys(errors).length > 0 && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
          Nothing was saved. Fix the fields marked below.
        </p>
      )}
      {field(
        "name",
        "Your name",
        <input
          name="name"
          autoComplete="name"
          maxLength={MAX_NAME_LENGTH}
          defaultValue={values.name}
          className={INPUT}
          {...invalid("name")}
        />,
      )}
      {field(
        "businessName",
        "Business name",
        <input
          name="businessName"
          autoComplete="organization"
          maxLength={MAX_NAME_LENGTH}
          defaultValue={values.businessName}
          className={INPUT}
          {...invalid("businessName")}
        />,
      )}
      <fieldset {...invalid("specialty")}>
        <legend className="text-sm font-medium">What you do</legend>
        <div className="mt-1 flex gap-4">
          {Object.entries(SPECIALTY_LABELS).map(([value, label]) => (
            <label key={value} className="flex items-center gap-2">
              <input
                type="radio"
                name="specialty"
                value={value}
                defaultChecked={values.specialty === value}
              />
              {label}
            </label>
          ))}
        </div>
        {error("specialty")}
      </fieldset>
      {field(
        "timeZone",
        "Time zone",
        <select
          ref={zone}
          name="timeZone"
          defaultValue={values.timeZone}
          className={INPUT}
          {...invalid("timeZone")}
        >
          {timeZones.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>,
      )}
      {field(
        "tagline",
        "Tagline (optional)",
        <input
          name="tagline"
          maxLength={MAX_TAGLINE_LENGTH}
          defaultValue={values.tagline}
          className={INPUT}
          {...invalid("tagline")}
        />,
      )}
      {field(
        "brandColor",
        "Brand colour",
        <input
          type="color"
          name="brandColor"
          defaultValue={values.brandColor}
          className="mt-1 block h-10 w-20 rounded-lg border border-neutral-300"
          {...invalid("brandColor")}
        />,
      )}

      <fieldset>
        <legend className="text-sm font-medium">Business hours</legend>
        <p className="text-sm text-neutral-600">
          In your time zone. Leave a day blank if you are closed.
        </p>
        {WEEKDAYS.map((day, index) => {
          const weekday = index + 1;
          const key = `hours.${weekday}`;
          return (
            <div key={day} role="group" aria-label={day} {...invalid(key)} className="mt-3">
              <p className="text-sm font-medium">{day}</p>
              {Array.from({ length: INTERVALS_PER_DAY }, (_, slot) => (
                <div key={slot} className="mt-1 flex items-center gap-2">
                  {(["start", "end"] as const).map((edge) => {
                    const name = hoursFieldName(weekday, slot, edge);
                    return (
                      <input
                        key={edge}
                        type="time"
                        name={name}
                        aria-label={`${day} ${edge === "start" ? "opens" : "closes"}${
                          slot > 0 ? " (second time)" : ""
                        }`}
                        defaultValue={values[name]}
                        className={TIME}
                      />
                    );
                  })}
                </div>
              ))}
              {error(key)}
            </div>
          );
        })}
      </fieldset>

      <button
        type="submit"
        disabled={pending}
        className="bg-brand w-full rounded-lg px-4 py-2 font-semibold text-white disabled:opacity-60"
      >
        {pending ? "Saving…" : submitLabel}
      </button>
    </form>
  );
}
