import { randomUUID } from "node:crypto";

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AreaShell } from "@/components/area-shell";
import { MarkRead } from "@/components/mark-read";
import { ReplyForm } from "@/components/reply-form";
import { getPrisma } from "@/lib/db";
import { findThread, type ReplyOption, type ThreadEntry } from "@/lib/inbox/conversations";
import { MAX_REPLY_CHARS } from "@/lib/inbox/send";
import { formatWhen } from "@/lib/messaging/format";
import { requireTrainerProfile } from "@/lib/trainer/require-profile";

import { submitReply } from "../actions";

export const metadata: Metadata = { title: "Conversation" };

const CHANNELS = { EMAIL: "Email", WHATSAPP: "WhatsApp" } as const;

const STATUSES = {
  QUEUED: "Waiting to send",
  SENDING: "Sending",
  SENT: "Sent",
  DELIVERED: "Delivered",
  READ: "Read",
  FAILED: "Not delivered",
  DEAD: "Not sent",
  BLOCKED: "Stopped: no consent",
} as const;

const UNAVAILABLE: Record<NonNullable<ReplyOption["unavailable"]>, string> = {
  WINDOW_CLOSED: "free-form replies are allowed only for 24 hours after they write to you.",
  SUSPENDED: "Messaging is unavailable for this account.",
  OPTED_OUT: "they have opted out.",
  BOUNCED: "their email address bounced.",
  NO_CONSENT: "they have not agreed to it, or have withdrawn.",
  UNVERIFIED: "the address has not been verified.",
};

function File({ entry }: { entry: Extract<ThreadEntry, { from: "client" }> }) {
  const { file } = entry;
  if (!file) return null;
  if (file.state !== "ready") {
    return (
      <p className="text-sm italic">
        {file.state === "waiting"
          ? "A file is still downloading."
          : "A file they sent could not be saved."}
      </p>
    );
  }
  return (
    <p className="mt-1">
      <a href={file.url} className="underline">
        {file.isImage ? (
          // Behind a per-trainer check, so the image optimiser cannot fetch it.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={file.url} alt={file.name} className="max-h-64 rounded-lg" />
        ) : (
          file.name
        )}
      </a>
    </p>
  );
}

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const profile = await requireTrainerProfile(`/trainer/inbox/${encodeURIComponent(id)}`);
  const thread = await findThread(getPrisma(), profile.id, id);
  if (!thread) notFound();
  const { client, entries, options } = thread;
  const unread = entries.filter((entry) => entry.from === "client" && entry.unread);

  return (
    <AreaShell title={client.name} userName={profile.user.name}>
      <p>
        <Link href="/trainer/inbox" className="underline">
          Back to inbox
        </Link>
      </p>
      <p className="mt-2 text-sm text-neutral-600">Times are yours. Theirs is {client.timeZone}.</p>

      <ol aria-label="Messages" className="mt-4 space-y-3">
        {entries.map((entry) => (
          <li
            key={entry.id}
            className={`rounded-xl p-3 ${
              entry.from === "client" ? "mr-8 bg-neutral-100" : "ml-8 border border-neutral-300"
            }`}
          >
            <p className="text-xs text-neutral-600">
              <strong>{entry.from === "client" ? client.name : "You"}</strong> ·{" "}
              {entry.channel ? CHANNELS[entry.channel] : "In the app"} ·{" "}
              {formatWhen(entry.at, profile.user.timeZone)}
              {entry.sessionTitle && ` · ${entry.sessionTitle}`}
              {entry.from === "client" && entry.unread && <strong> · New</strong>}
            </p>
            {entry.body && <p className="mt-1 break-words whitespace-pre-line">{entry.body}</p>}
            {entry.from === "client" ? (
              <File entry={entry} />
            ) : (
              <p className="mt-1 text-xs text-neutral-600">
                {entry.fileName && `File: ${entry.fileName} · `}
                {STATUSES[entry.status]}
                {entry.error && ` (${entry.error})`}
              </p>
            )}
          </li>
        ))}
      </ol>
      {entries.length === 0 && <p className="text-sm">No messages yet.</p>}

      {options
        .filter((option) => option.unavailable)
        .map((option) => (
          <p key={option.channel} className="mt-4 text-sm">
            {CHANNELS[option.channel]}: {UNAVAILABLE[option.unavailable!]}
          </p>
        ))}
      <ReplyForm
        action={submitReply}
        clientProfileId={client.id}
        channels={options
          .filter((option) => !option.unavailable)
          .map(({ channel }) => ({ value: channel, label: CHANNELS[channel] }))}
        nonce={randomUUID()}
        maxLength={MAX_REPLY_CHARS}
      />
      <MarkRead clientProfileId={client.id} replyIds={unread.map((entry) => entry.id)} />
    </AreaShell>
  );
}
