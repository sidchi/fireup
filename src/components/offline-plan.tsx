"use client";

import { useEffect, useState } from "react";

import {
  clearOfflinePlan,
  readOfflinePlan,
  saveOfflinePlan,
  type OfflinePlan,
} from "@/lib/client/offline-plan";

/** Keeps the device's copy in step with what the client's page is showing. */
export function SaveOfflinePlan({ plan }: { plan: OfflinePlan }) {
  useEffect(() => saveOfflinePlan(plan), [plan]);
  return null;
}

/** Whoever is signing in may not be who was last signed in on this device. */
export function ClearOfflinePlan() {
  useEffect(() => clearOfflinePlan(), []);
  return null;
}

/** The saved copy, on the offline page. Renders nothing on the server, which has no copy. */
export function SavedPlan() {
  const [plan, setPlan] = useState<OfflinePlan | null>(null);
  useEffect(() => setPlan(readOfflinePlan()), []);
  if (!plan) return null;

  return (
    <section aria-labelledby="saved-heading" className="mt-10 text-left">
      <h2 id="saved-heading" className="text-xl font-semibold">
        Today&apos;s plan, {plan.dateLabel}
      </h2>
      <p className="mt-1 text-sm text-neutral-600">
        Saved on this device when you last opened it. Changes since then are not shown.
      </p>
      {plan.sessions.map((session, index) => (
        <article key={index} className="mt-4 rounded-xl border border-neutral-300 p-4">
          <h3 className="font-semibold">{session.title}</h3>
          <p className="text-sm text-neutral-600">
            {session.time} · {session.trainer}
            {session.done && " · Done"}
          </p>
          <ul className="mt-2 space-y-2">
            {session.items.map((item, position) => (
              <li key={position}>
                <p className="break-words">{item.title}</p>
                {item.details && (
                  <p className="text-sm whitespace-pre-line text-neutral-600">{item.details}</p>
                )}
                {item.videoUrl && (
                  <a href={item.videoUrl} className="text-sm underline">
                    Video (needs a connection)
                  </a>
                )}
              </li>
            ))}
          </ul>
        </article>
      ))}
    </section>
  );
}
