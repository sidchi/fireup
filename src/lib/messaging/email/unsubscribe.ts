/**
 * Unsubscribe links. The token names a channel and is signed, so it needs no table, cannot be
 * forged and never expires: a link in an old email must keep working. All it can do is stop mail.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

import type { PrismaClient } from "@/generated/prisma/client";
import { optOutChannel } from "@/lib/consent";

/** The prefix keeps these signatures apart from everything else keyed with the app secret. */
const sign = (secret: string, channelId: string) =>
  createHmac("sha256", secret).update(`unsubscribe:v1:${channelId}`).digest("base64url");

export function unsubscribeToken(secret: string, channelId: string): string {
  return `${channelId}.${sign(secret, channelId)}`;
}

/** The channel a token was made for, or null if this app did not make it. */
export function readUnsubscribeToken(secret: string, token: string): string | null {
  const [channelId, signature, ...rest] = token.split(".");
  if (!channelId || !signature || rest.length > 0) return null;
  const expected = Buffer.from(sign(secret, channelId));
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual) ? channelId : null;
}

export type LinkConfig = { origin: string; secret: string };

export function unsubscribeLinks({ origin, secret }: LinkConfig, channelId: string) {
  const token = unsubscribeToken(secret, channelId);
  return {
    /** For the person to click: asks before doing anything, as mail scanners follow links. */
    page: `${origin}/unsubscribe/${token}`,
    /** For the List-Unsubscribe header: a mail client POSTs here. */
    oneClick: `${origin}/api/unsubscribe/${token}`,
  };
}

/**
 * The POST behind both the header and the page's button. A valid token always gets the same
 * answer, whether or not the channel still exists, so it reveals nothing.
 */
export async function receiveUnsubscribe(
  prisma: PrismaClient,
  secret: string,
  token: string,
  request: Request,
): Promise<Response> {
  const channelId = readUnsubscribeToken(secret, token);
  if (!channelId) return new Response("This unsubscribe link is not valid.", { status: 404 });
  await optOutChannel(prisma, channelId, "UNSUBSCRIBE_LINK");

  const form = await request.formData().catch(() => null);
  // The page's form is sent back to the page; a mail client only needs the status.
  return form?.get("from") === "page"
    ? new Response(null, { status: 303, headers: { Location: `/unsubscribe/${token}?done=1` } })
    : new Response("Unsubscribed.");
}
