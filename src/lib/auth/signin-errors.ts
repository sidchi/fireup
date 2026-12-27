/** Turns NextAuth's error codes into something a person can act on. */
const MESSAGES: Record<string, string> = {
  RateLimited: "Too many sign-in links were requested. Wait 15 minutes and try again.",
  Verification: "That sign-in link has expired or was already used. Request a new one.",
  OAuthAccountNotLinked:
    "This email already has an account. Sign in with an email link instead of Google.",
  Suspended: "This account has been suspended. Contact whoever runs this service.",
  AccessDenied: "We could not sign you in with that account.",
  EmailSignin: "We could not send the email. Check the address and try again.",
};

export function signInErrorMessage(code: string | undefined): string | null {
  if (!code) return null;
  return Object.hasOwn(MESSAGES, code) ? MESSAGES[code]! : "Sign-in failed. Please try again.";
}
