export const DEFAULT_CALLBACK = "/dashboard";

/** Only paths on this site may follow sign-in, so a crafted link cannot send people away. */
export function safeCallbackPath(value: string | undefined): string {
  if (!value || !value.startsWith("/")) return DEFAULT_CALLBACK;
  const base = "http://app.invalid";
  return new URL(value, base).origin === base ? value : DEFAULT_CALLBACK;
}
