"use server";

/** Inbox server actions. Each asks who is calling before it touches anything. */
import { revalidatePath } from "next/cache";

import { authSecret } from "@/lib/auth/options";
import type { ChannelType } from "@/generated/prisma/enums";
import { getPrisma } from "@/lib/db";
import { createFileStore } from "@/lib/files/create";
import { markRead } from "@/lib/inbox/conversations";
import { setReplyEmails } from "@/lib/inbox/notify";
import { MAX_REPLY_CHARS, sendTrainerReply, type SendResult } from "@/lib/inbox/send";
import { createChannelProviders } from "@/lib/messaging/create";
import { unsubscribeLinks } from "@/lib/messaging/email/unsubscribe";
import { appOrigin } from "@/lib/origin";
import { requireTrainerProfile } from "@/lib/trainer/require-profile";

export type ReplyFormState = {
  /** Counts messages accepted, so the form can empty itself. */
  accepted: number;
  text: string;
  notice: string | null;
  error: string | null;
};

const NOTICES = {
  sent: "Sent.",
  pending: "Not sent yet. It is waiting in the queue.",
  failed: "It could not be delivered. The conversation shows why.",
};

const ERRORS: Record<Extract<SendResult, { outcome: "rejected" }>["reason"], string> = {
  empty: "Write a message first.",
  "too-long": `Use at most ${MAX_REPLY_CHARS} characters.`,
  invalid: "This form is out of date. Reload the page and check what was sent.",
  "not-found": "That channel is no longer available.",
  limit: "You have reached today's limit for messages.",
  WINDOW_CLOSED: "WhatsApp's 24-hour window has closed. Use email, or wait for them to write.",
  SUSPENDED: "Messaging is unavailable for this account.",
  UNVERIFIED: "That address has not been verified.",
  OPTED_OUT: "This client has opted out.",
  BOUNCED: "Email to this client bounced.",
  NO_CONSENT: "This client has not agreed to messages on that channel.",
};

const text = (data: FormData, name: string) => {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
};

export async function submitReply(
  previous: ReplyFormState,
  data: FormData,
): Promise<ReplyFormState> {
  const profile = await requireTrainerProfile("/trainer/inbox");
  const typed = text(data, "text");
  const secret = authSecret(process.env);
  if (!secret) throw new Error("NEXTAUTH_SECRET is not set.");
  const links = { origin: appOrigin(process.env), secret };

  const result = await sendTrainerReply(
    getPrisma(),
    profile.id,
    {
      clientProfileId: text(data, "clientProfileId"),
      channel: text(data, "channel") as ChannelType,
      text: typed,
      nonce: text(data, "nonce"),
    },
    {
      links,
      providers: createChannelProviders(process.env),
      files: createFileStore(process.env),
      unsubscribeUrl: (channelId) => unsubscribeLinks(links, channelId).oneClick,
    },
  );
  if (result.outcome === "rejected") {
    return { ...previous, text: typed, notice: null, error: ERRORS[result.reason] };
  }
  revalidatePath("/trainer/inbox/[id]", "page");
  const notice = NOTICES[result.outcome];
  return { accepted: previous.accepted + 1, text: "", notice, error: null };
}

export async function markConversationRead(clientProfileId: string, replyIds: string[]) {
  const profile = await requireTrainerProfile("/trainer/inbox");
  if (typeof clientProfileId !== "string" || !Array.isArray(replyIds)) return;
  const ids = replyIds.filter((id): id is string => typeof id === "string");
  await markRead(getPrisma(), profile.id, clientProfileId, ids);
}

export async function toggleReplyEmails(data: FormData): Promise<void> {
  const profile = await requireTrainerProfile("/trainer/inbox");
  await setReplyEmails(getPrisma(), profile.id, text(data, "on") === "true");
  revalidatePath("/trainer/inbox");
}
