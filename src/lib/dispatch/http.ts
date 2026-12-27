/** Who may start a run, and what they are told. Vercel Cron sends `CRON_SECRET` as a bearer token. */
import { createHash, timingSafeEqual } from "node:crypto";

import type { DispatchSummary } from "./run";

const digest = (value: string) => createHash("sha256").update(value).digest();

export async function handleDispatch(
  request: Request,
  secret: string | undefined,
  run: () => Promise<DispatchSummary>,
  log: (line: string) => void = (line) => void process.stdout.write(`${line}\n`),
): Promise<Response> {
  const headers = { "Cache-Control": "no-store" };
  // Closed by default: without a secret, anyone could make the app send.
  if (!secret) {
    return Response.json({ error: "CRON_SECRET is not set." }, { status: 503, headers });
  }
  // Hashed first, so the comparison takes the same time whatever the length of the guess.
  const given = digest(request.headers.get("authorization") ?? "");
  if (!timingSafeEqual(given, digest(`Bearer ${secret}`))) {
    return Response.json({ error: "Unauthorized." }, { status: 401, headers });
  }
  const summary = await run();
  log(JSON.stringify({ event: "dispatch", ...summary }));
  // A failed phase shows up as a failed cron run.
  return Response.json(summary, { status: summary.failed.length ? 500 : 200, headers });
}
