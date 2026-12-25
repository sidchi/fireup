/** The addresses people type, normalised to the form they are stored and compared in. */
import { normalizeEmail } from "@/lib/auth/email";

const MAX_EMAIL_LENGTH = 254;

/** A lower-cased address, or null. Only a shape check: the one-time code is the real test. */
export function parseEmail(value: string): string | null {
  const email = normalizeEmail(value);
  return email.length <= MAX_EMAIL_LENGTH && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)
    ? email
    : null;
}

/**
 * An E.164 number ("+447700900123"), or null. The country code is required: clients are anywhere
 * in the world, so guessing one would message a stranger.
 */
export function parsePhone(value: string): string | null {
  const phone = value.replace(/[\s().-]/g, "");
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : null;
}
