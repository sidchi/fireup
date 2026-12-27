import type { Metadata } from "next";
import Link from "next/link";

import { AreaShell } from "@/components/area-shell";
import type { ChannelType, ConsentAction, ConsentSource } from "@/generated/prisma/enums";
import { HOME_PATHS } from "@/lib/auth/access";
import { requireRole } from "@/lib/auth/server";
import { getPrisma } from "@/lib/db";
import { listConsents } from "@/lib/privacy/consent-settings";
import { DELETE_CONFIRMATION, RETENTION_DAYS } from "@/lib/privacy/policy";

import { changeConsent, deleteMyAccount } from "./actions";

export const metadata: Metadata = { title: "Privacy and data" };

const CHANNELS: Record<ChannelType, string> = { EMAIL: "Email", WHATSAPP: "WhatsApp" };

const ACTIONS: Record<ConsentAction, string> = { GRANTED: "Allowed", REVOKED: "Withdrawn" };

const SOURCES: Record<ConsentSource, string> = {
  INVITE_ACCEPTANCE: "when you accepted the invite",
  SETTINGS: "on this page",
  INBOUND_KEYWORD: "by a message you sent",
  UNSUBSCRIBE_LINK: "with an unsubscribe link",
  SPAM_COMPLAINT: "after a spam report",
  ADMIN: "by an administrator",
};

const RESULTS: Record<string, string> = {
  done: "Saved.",
  unchanged: "Nothing changed: it was already so.",
  "not-found": "That no longer exists.",
  confirm: `To delete your account, type ${DELETE_CONFIRMATION} exactly.`,
  "last-admin": "You are the only admin. Make another before deleting this account.",
  "subscription-active":
    "Cancel your subscription first, under Plan and billing, so that you are not charged again.",
  "billing-unavailable": "We could not check your subscription. Please try again later.",
};

export default async function PrivacyPage({
  searchParams,
}: {
  searchParams: Promise<{ result?: string }>;
}) {
  const user = await requireRole("/account/privacy", "TRAINER", "CLIENT", "ADMIN");
  const { result = "" } = await searchParams;
  const notice = Object.hasOwn(RESULTS, result) ? RESULTS[result] : null;
  const consents = user.role === "CLIENT" ? await listConsents(getPrisma(), user.id) : [];

  return (
    <AreaShell title="Privacy and data" userName={user.name}>
      <p>
        <Link href={HOME_PATHS[user.role]} className="underline">
          Back to home
        </Link>
      </p>
      {notice && (
        <p role="status" className="mt-4 rounded-lg bg-neutral-100 p-3 text-sm">
          {notice}
        </p>
      )}

      {consents.length > 0 && (
        <section aria-labelledby="consent-heading" className="mt-8">
          <h2 id="consent-heading" className="font-semibold">
            Messages you have agreed to
          </h2>
          {consents.map(({ clientProfileId, trainer, channel, allowed, wording, history }) => {
            const name = `${CHANNELS[channel.type]} from ${trainer}`;
            return (
              <article
                key={`${clientProfileId}:${channel.id}`}
                aria-label={name}
                className="mt-3 rounded-xl border border-neutral-300 p-4"
              >
                <h3 className="font-medium">{name}</h3>
                <p className="text-sm break-words text-neutral-600">
                  {channel.address} · <strong>{allowed ? "Allowed" : "Not allowed"}</strong>
                </p>
                {channel.bouncedAt && (
                  <p className="text-sm">
                    Mail to this address is being refused, so nothing is sent.
                  </p>
                )}
                {channel.verifiedAt && (
                  <form action={changeConsent} className="mt-2">
                    <input type="hidden" name="clientProfileId" value={clientProfileId} />
                    <input type="hidden" name="channelId" value={channel.id} />
                    <input type="hidden" name="allow" value={allowed ? "no" : "yes"} />
                    {!allowed && <p className="mb-2 text-sm">&ldquo;{wording}&rdquo;</p>}
                    <button type="submit" className="text-sm underline">
                      {allowed ? "Withdraw" : "I agree"}
                      <span className="sr-only">: {name}</span>
                    </button>
                  </form>
                )}
                {history.length > 0 && (
                  <details className="mt-2 text-sm">
                    <summary>History</summary>
                    <ul className="mt-1 text-neutral-600">
                      {history.map((event) => (
                        <li key={event.id}>
                          {event.createdAt.toISOString().slice(0, 10)}: {ACTIONS[event.action]}{" "}
                          {SOURCES[event.source]}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </article>
            );
          })}
        </section>
      )}

      <section aria-labelledby="export-heading" className="mt-8">
        <h2 id="export-heading" className="font-semibold">
          Download your data
        </h2>
        <p className="mt-1 text-sm">
          A JSON file of what is held for your account. It lists your files with the address to
          download each one while you are signed in.
        </p>
        <p className="mt-2">
          <a href="/api/account/export" download className="underline">
            Download my data
          </a>
        </p>
      </section>

      <section aria-labelledby="retention-heading" className="mt-8">
        <h2 id="retention-heading" className="font-semibold">
          How long things are kept
        </h2>
        <ul className="mt-1 list-disc pl-5 text-sm">
          <li>Messages and replies, with their files: {RETENTION_DAYS.conversations} days.</li>
          <li>Invites nobody accepted: {RETENTION_DAYS.unusedInvites} days after they lapse.</li>
          <li>
            The record of account changes, which holds no names or content:{" "}
            {RETENTION_DAYS.auditEvents} days.
          </li>
          <li>Everything else: until the account is deleted.</li>
        </ul>
      </section>

      <section aria-labelledby="delete-heading" className="mt-8">
        <h2 id="delete-heading" className="font-semibold">
          Delete your account
        </h2>
        <p className="mt-1 text-sm">
          {user.role === "TRAINER"
            ? "This removes your profile, library, plans, files and every conversation, for you and your clients. A client with no other trainer is deleted too."
            : "This removes your account and everything recorded about you, with every trainer."}{" "}
          It cannot be undone. Download your data first if you want a copy.
        </p>
        <form action={deleteMyAccount} className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-sm">
            Type {DELETE_CONFIRMATION} to confirm
            <input
              name="confirm"
              required
              autoComplete="off"
              className="mt-1 block rounded-lg border border-neutral-300 px-3 py-2"
            />
          </label>
          <button type="submit" className="rounded-lg bg-red-700 px-4 py-2 text-white">
            Delete my account
          </button>
        </form>
      </section>
    </AreaShell>
  );
}
