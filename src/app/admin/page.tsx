import type { Metadata } from "next";
import Link from "next/link";

import { AdminShell } from "@/components/admin-shell";
import { resultMessage } from "@/lib/admin/labels";
import {
  countAccounts,
  countMessages,
  listProblems,
  listTrainerSignals,
  SIGNAL_DAYS,
  STATUS_DAYS,
} from "@/lib/admin/monitoring";
import { requireRole } from "@/lib/auth/server";
import { getPrisma } from "@/lib/db";

import { retryMessage } from "./actions";

export const metadata: Metadata = { title: "Administration" };

const STATUSES = [
  ["QUEUED", "Queued"],
  ["SENDING", "Sending"],
  ["SENT", "Sent"],
  ["DELIVERED", "Delivered"],
  ["READ", "Read"],
  ["FAILED", "Failed"],
  ["DEAD", "Dead letter"],
  ["BLOCKED", "Blocked"],
] as const;

function Counts({ items }: { items: readonly (readonly [string, number])[] }) {
  return (
    <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt className="text-sm text-neutral-600">{label}</dt>
          <dd className="text-2xl font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default async function AdminHomePage({
  searchParams,
}: {
  searchParams: Promise<{ result?: string }>;
}) {
  const user = await requireRole("/admin", "ADMIN");
  const { result } = await searchParams;
  const prisma = getPrisma();
  const [accounts, messages, problems, signals] = await Promise.all([
    countAccounts(prisma),
    countMessages(prisma),
    listProblems(prisma),
    listTrainerSignals(prisma),
  ]);

  return (
    <AdminShell title="Administration" userName={user.name} notice={resultMessage(result)}>
      <h2 className="mt-8 font-semibold">Accounts</h2>
      <Counts
        items={[
          ["Trainers", accounts.trainers],
          ["Clients", accounts.clients],
          ["Admins", accounts.admins],
          ["Suspended", accounts.suspended],
        ]}
      />

      <h2 className="mt-8 font-semibold">Messages, last {STATUS_DAYS} days</h2>
      <Counts items={STATUSES.map(([status, label]) => [label, messages[status] ?? 0])} />

      <section aria-labelledby="problems-heading" className="mt-8">
        <h2 id="problems-heading" className="font-semibold">
          Recent delivery problems
        </h2>
        {problems.length === 0 && <p className="mt-2 text-sm">None.</p>}
        <ul className="mt-2 divide-y divide-neutral-200">
          {problems.map((problem) => (
            <li key={problem.id} className="flex items-center justify-between gap-4 py-2 text-sm">
              <div>
                <p>
                  <Link href={`/admin/users/${problem.trainer.userId}`} className="underline">
                    {problem.trainer.businessName}
                  </Link>{" "}
                  · {problem.channel === "EMAIL" ? "Email" : "WhatsApp"} · {problem.status} (
                  {problem.lastError ?? "no code"})
                </p>
                <p className="text-neutral-600">
                  {problem.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC ·{" "}
                  {problem.attempts} attempts
                </p>
              </div>
              {problem.retryable && (
                <form action={retryMessage}>
                  <input type="hidden" name="messageId" value={problem.id} />
                  <button type="submit" className="underline">
                    Retry<span className="sr-only"> message {problem.id}</span>
                  </button>
                </form>
              )}
            </li>
          ))}
        </ul>
        {problems.some((problem) => problem.retryable) && (
          <p className="mt-2 text-sm text-neutral-600">
            A dead letter may already have arrived (“outcome-unknown”): retrying can send it twice.
          </p>
        )}
      </section>

      <section aria-labelledby="signals-heading" className="mt-8">
        <h2 id="signals-heading" className="font-semibold">
          Trainers to watch
        </h2>
        <p className="text-sm text-neutral-600">
          Spam complaints and opt-outs over {SIGNAL_DAYS} days, and messages used this month.
        </p>
        {signals.length === 0 && <p className="mt-2 text-sm">Nothing to show yet.</p>}
        <ul className="mt-2 divide-y divide-neutral-200">
          {signals.map((signal) => (
            <li key={signal.userId} className="py-2 text-sm">
              <Link href={`/admin/users/${signal.userId}`} className="font-medium underline">
                {signal.businessName}
              </Link>
              {signal.suspended && " (suspended)"}
              <p>
                {signal.complaints} complaints · {signal.optOuts} opt-outs · {signal.used} of{" "}
                {signal.quota} messages
              </p>
            </li>
          ))}
        </ul>
      </section>
    </AdminShell>
  );
}
