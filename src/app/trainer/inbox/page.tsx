import type { Metadata } from "next";
import Link from "next/link";

import { AreaShell } from "@/components/area-shell";
import { getPrisma } from "@/lib/db";
import { listConversations } from "@/lib/inbox/conversations";
import { formatWhen } from "@/lib/messaging/format";
import { requireTrainerProfile } from "@/lib/trainer/require-profile";

import { toggleReplyEmails } from "./actions";

export const metadata: Metadata = { title: "Inbox" };

export default async function InboxPage() {
  const profile = await requireTrainerProfile("/trainer/inbox");
  const conversations = await listConversations(getPrisma(), profile.id);
  const { replyEmails } = profile;

  return (
    <AreaShell title="Inbox" userName={profile.user.name}>
      <p>
        <Link href="/trainer" className="underline">
          Back to trainer home
        </Link>
      </p>

      <form action={toggleReplyEmails} className="mt-4 text-sm">
        <input type="hidden" name="on" value={String(!replyEmails)} />
        Email me about new replies: <strong>{replyEmails ? "on" : "off"}</strong>{" "}
        <button type="submit" className="underline">
          Turn {replyEmails ? "off" : "on"}
        </button>
      </form>

      <ul aria-label="Conversations" className="mt-4 divide-y divide-neutral-200">
        {conversations.map((conversation) => (
          <li key={conversation.clientProfileId} className="py-3">
            <Link
              href={`/trainer/inbox/${conversation.clientProfileId}`}
              className="font-medium underline"
            >
              {conversation.name}
            </Link>
            {conversation.unread > 0 && (
              <span className="bg-brand ml-2 rounded-full px-2 py-0.5 text-xs font-semibold text-white">
                {conversation.unread} unread
              </span>
            )}
            <p className="text-sm break-words">{conversation.preview}</p>
            <p className="text-xs text-neutral-600">
              {formatWhen(conversation.lastAt, profile.user.timeZone)}
            </p>
          </li>
        ))}
      </ul>
      {conversations.length === 0 && <p className="text-sm">No messages yet.</p>}
    </AreaShell>
  );
}
