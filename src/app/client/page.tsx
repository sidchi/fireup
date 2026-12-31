import { randomUUID } from "node:crypto";

import type { Metadata } from "next";
import Link from "next/link";

import { AreaShell } from "@/components/area-shell";
import { DoneButton } from "@/components/done-button";
import { InstallPrompt } from "@/components/install-prompt";
import { NoteForm } from "@/components/note-form";
import { SaveOfflinePlan } from "@/components/offline-plan";
import { PushSettings } from "@/components/push-settings";
import { requireRole } from "@/lib/auth/server";
import { MAX_NOTE_CHARS } from "@/lib/client/note";
import type { OfflinePlan } from "@/lib/client/offline-plan";
import { getClientPlan, type ClientPlan, type TodayEntry } from "@/lib/client/plan";
import { getPrisma } from "@/lib/db";
import { createPush } from "@/lib/push/sender";
import { formatDate, formatInstant, formatTimeOfDay, toLocal } from "@/lib/schedule/local-time";

import { submitNote, toggleDone } from "./actions";

export const metadata: Metadata = { title: "Your plan" };

const timeOf = (instant: Date, timeZone: string) =>
  formatTimeOfDay(toLocal(instant, timeZone).minute);

/** What the device keeps: text and links only. Files stay behind the signed-in download. */
function offlineCopy({ date, endOfDay, today, timeZone }: ClientPlan): OfflinePlan {
  return {
    version: 1,
    validUntil: endOfDay.toISOString(),
    dateLabel: formatDate(date),
    sessions: today.map(({ title, trainer, startsAt, done, items }) => ({
      title,
      trainer,
      time: timeOf(startsAt, timeZone),
      done,
      items: items.map(({ title, details, videoUrl }) => ({ title, details, videoUrl })),
    })),
  };
}

function TodayCard({ entry, timeZone }: { entry: TodayEntry; timeZone: string }) {
  const time = timeOf(entry.startsAt, timeZone);
  return (
    <article aria-label={entry.title} className="mt-3 rounded-xl border border-neutral-300 p-4">
      <h3 className="text-lg font-semibold">{entry.title}</h3>
      <p className="text-sm text-neutral-600">
        {time} · {entry.trainer}
        {entry.done && <strong> · Done</strong>}
      </p>
      <ul className="mt-3 space-y-3">
        {entry.items.map((item) => (
          <li key={item.id}>
            <p className="break-words">{item.title}</p>
            {item.details && (
              <p className="text-sm whitespace-pre-line text-neutral-600">{item.details}</p>
            )}
            {item.videoUrl && (
              <a
                href={item.videoUrl}
                target="_blank"
                rel="noreferrer"
                className="text-sm underline"
              >
                Watch video<span className="sr-only">: {item.title}</span>
              </a>
            )}
          </li>
        ))}
      </ul>
      {entry.files.length > 0 && (
        <ul aria-label="Files" className="mt-3 space-y-1">
          {entry.files.map((file) => (
            <li key={file.id}>
              <a href={`/api/attachments/${file.id}`} className="break-words underline">
                {file.fileName}
              </a>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4">
        <DoneButton
          occurrenceId={entry.id}
          done={entry.done}
          label={`${entry.title} at ${time}`}
          action={toggleDone}
        />
      </div>
    </article>
  );
}

export default async function ClientHomePage() {
  const user = await requireRole("/client", "CLIENT");
  const plan = await getClientPlan(getPrisma(), user.id);
  const { timeZone, today, next, history, trainers } = plan;
  const push = createPush(process.env);

  // Each relationship, followed by today's sessions with them.
  const topics = trainers.flatMap(({ clientProfileId, name }) => [
    { value: clientProfileId, label: name },
    ...new Map(
      today
        .filter((entry) => entry.clientProfileId === clientProfileId)
        .map((entry) => [
          entry.sessionId,
          {
            value: `${clientProfileId}:${entry.sessionId}`,
            label: `${name}, about ${entry.title}`,
          },
        ]),
    ).values(),
  ]);

  return (
    <AreaShell title="Your plan" userName={user.name}>
      <SaveOfflinePlan plan={offlineCopy(plan)} />
      <InstallPrompt />

      <p className="mb-4">
        <Link href="/client/progress" className="underline">
          Your progress
        </Link>
      </p>

      <section aria-labelledby="today-heading">
        <h2 id="today-heading" className="text-xl font-semibold">
          Today, {formatDate(plan.date)}
        </h2>
        {today.map((entry) => (
          <TodayCard key={entry.id} entry={entry} timeZone={timeZone} />
        ))}
        {today.length === 0 && <p className="mt-2">Nothing planned for today.</p>}
        {next && (
          <p className="mt-3 text-sm">
            Next: {next.title}, {formatInstant(next.startsAt, timeZone)} ({next.trainer})
          </p>
        )}
      </section>

      {topics.length > 0 && (
        <section aria-labelledby="message-heading" className="mt-8">
          <h2 id="message-heading" className="font-semibold">
            Send a message
          </h2>
          <NoteForm
            action={submitNote}
            topics={topics}
            nonce={randomUUID()}
            maxLength={MAX_NOTE_CHARS}
          />
        </section>
      )}

      {push && <PushSettings publicKey={push.publicKey} about="your plan is ready" />}

      <section aria-labelledby="history-heading" className="mt-8">
        <h2 id="history-heading" className="font-semibold">
          History
        </h2>
        {history.length === 0 && <p className="mt-2 text-sm">No earlier sessions yet.</p>}
        <ul aria-labelledby="history-heading" className="mt-2 divide-y divide-neutral-200">
          {history.map((entry) => {
            const when = formatInstant(entry.startsAt, timeZone);
            return (
              <li key={entry.id} className="flex items-center justify-between gap-4 py-2">
                <div className="min-w-0">
                  <p className="break-words">{entry.title}</p>
                  <p className="text-sm text-neutral-600">
                    {when} · {entry.trainer} · {entry.done ? "Done" : "Not marked done"}
                  </p>
                </div>
                {entry.canChange && (
                  <DoneButton
                    occurrenceId={entry.id}
                    done={entry.done}
                    label={`${entry.title} on ${when}`}
                    action={toggleDone}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </AreaShell>
  );
}
