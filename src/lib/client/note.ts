/**
 * A message a client writes in the app. It is stored as a `Reply` with no channel, so it lands
 * in the trainer's inbox beside what arrived on WhatsApp. Nothing is sent to any provider.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { consumeRateLimit } from "@/lib/rate-limit";

export const MAX_NOTE_CHARS = 1000;
export const NOTE_LIMIT = { limit: 50, windowMs: 24 * 60 * 60 * 1000 } as const;

export type NoteInput = {
  clientProfileId: string;
  /** The session it is about, if the client picked one. */
  sessionId: string | null;
  text: string;
  /** A UUID rendered into the form, so that submitting it twice stores one message. */
  nonce: string;
};

export type NoteResult =
  | { outcome: "sent"; clientProfileId: string }
  | { outcome: "rejected"; reason: "empty" | "too-long" | "invalid" | "not-found" | "limit" };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const rejected = (reason: Extract<NoteResult, { outcome: "rejected" }>["reason"]): NoteResult => ({
  outcome: "rejected",
  reason,
});

/** `userId` must be the signed-in client's own. */
export async function sendNote(
  prisma: PrismaClient,
  userId: string,
  { clientProfileId, sessionId, text, nonce }: NoteInput,
  now: Date = new Date(),
): Promise<NoteResult> {
  // Browsers submit line breaks as CRLF but count them as one character against `maxlength`.
  const body = text.replace(/\r\n/g, "\n").trim();
  if (!body) return rejected("empty");
  if (body.length > MAX_NOTE_CHARS) return rejected("too-long");
  if (!UUID.test(nonce)) return rejected("invalid");

  const profile = await prisma.clientProfile.findUnique({
    where: { id: clientProfileId, userId },
    select: { id: true },
  });
  if (!profile) return rejected("not-found");
  if (sessionId) {
    const session = await prisma.session.findUnique({
      where: { id: sessionId, plan: { clientProfileId } },
      select: { id: true },
    });
    if (!session) return rejected("not-found");
  }

  const limit = { scope: "app-note", subject: userId, ...NOTE_LIMIT };
  if (!(await consumeRateLimit(prisma, limit, now))) return rejected("limit");

  const providerMessageId = `app:${clientProfileId}:${nonce}`;
  try {
    await prisma.reply.create({
      data: {
        clientProfileId,
        userId,
        sessionId,
        providerMessageId,
        body,
        receivedAt: now,
      },
    });
  } catch (error) {
    if ((error as { code?: string }).code !== "P2002") throw error;
    const stored = await prisma.reply.findUniqueOrThrow({
      where: { providerMessageId },
      select: { body: true },
    });
    // The same form sent again is fine; different words under an old nonce were not stored.
    if (stored.body !== body) return rejected("invalid");
  }
  return { outcome: "sent", clientProfileId };
}
