"use server";

/** Client server actions. Each is a public endpoint, so each asks who is calling. */
import { revalidatePath } from "next/cache";
import { after } from "next/server";

import { requireRole } from "@/lib/auth/server";
import { MAX_NOTE_CHARS, sendNote, type NoteResult } from "@/lib/client/note";
import { setDone } from "@/lib/client/plan";
import { getPrisma } from "@/lib/db";
import { notifyTrainers } from "@/lib/inbox/notify";
import { createMailer } from "@/lib/mail/create";
import { appOrigin } from "@/lib/origin";

export type NoteFormState = {
  /** Counts messages accepted, so the form can empty itself. */
  accepted: number;
  text: string;
  notice: string | null;
  error: string | null;
};

const ERRORS: Record<Extract<NoteResult, { outcome: "rejected" }>["reason"], string> = {
  empty: "Write a message first.",
  "too-long": `Use at most ${MAX_NOTE_CHARS} characters.`,
  invalid: "This form is out of date. Reload the page and try again.",
  "not-found": "That is no longer available. Reload the page.",
  limit: "You have reached today's limit for messages.",
};

const field = (data: FormData, name: string) => {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
};

export async function toggleDone(data: FormData): Promise<void> {
  const user = await requireRole("/client", "CLIENT");
  await setDone(getPrisma(), user.id, field(data, "occurrenceId"), field(data, "done") === "true");
  // Also when nothing changed: the page was out of date.
  revalidatePath("/client");
}

export async function submitNote(previous: NoteFormState, data: FormData): Promise<NoteFormState> {
  const user = await requireRole("/client", "CLIENT");
  const typed = field(data, "text");
  // "<relationship>" or "<relationship>:<session>".
  const [clientProfileId = "", sessionId] = field(data, "about").split(":");
  const result = await sendNote(getPrisma(), user.id, {
    clientProfileId,
    sessionId: sessionId || null,
    text: typed,
    nonce: field(data, "nonce"),
  });
  if (result.outcome === "rejected") {
    return { ...previous, text: typed, notice: null, error: ERRORS[result.reason] };
  }
  // The trainer's email must not make the client wait, or fail their message.
  after(async () => {
    try {
      await notifyTrainers(getPrisma(), [result.clientProfileId], {
        mailer: createMailer(process.env),
        origin: appOrigin(process.env),
      });
    } catch (error) {
      console.error(`[client] trainer notification failed (${(error as Error).name})`);
    }
  });
  revalidatePath("/client");
  return { accepted: previous.accepted + 1, text: "", notice: "Sent.", error: null };
}
