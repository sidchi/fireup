/**
 * The public origin for links the app sends. Taken from configuration, never from the request's
 * Host header, which the sender of a request controls.
 */
export function appOrigin(env: Record<string, string | undefined>): string {
  const url = env.NEXTAUTH_URL || env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  return new URL(url).origin;
}
