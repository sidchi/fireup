import { authSecret } from "@/lib/auth/options";
import { getPrisma } from "@/lib/db";
import { receiveUnsubscribe } from "@/lib/messaging/email/unsubscribe";

type Context = { params: Promise<{ token: string }> };

/** No sign-in: the signed token is the permission, and it can only stop mail. */
export async function POST(request: Request, { params }: Context) {
  const secret = authSecret(process.env);
  if (!secret) return new Response("Not configured.", { status: 503 });
  return receiveUnsubscribe(getPrisma(), secret, (await params).token, request);
}

/** Some mail clients open the header's address instead of posting to it. */
export async function GET(_request: Request, { params }: Context) {
  const token = encodeURIComponent((await params).token);
  return new Response(null, { status: 303, headers: { Location: `/unsubscribe/${token}` } });
}
