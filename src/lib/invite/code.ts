/** Six-digit one-time codes that prove someone reads an email address or WhatsApp number. */
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

import { CODE_LENGTH } from "./code-length";

export const CODE_MAX_AGE_MS = 10 * 60 * 1000;
/** Guesses allowed at one code. */
export const CODE_MAX_ATTEMPTS = 5;

export function generateCode(): string {
  return String(randomInt(10 ** CODE_LENGTH)).padStart(CODE_LENGTH, "0");
}

/**
 * Keyed with the app secret: there are only a million codes, so a plain hash in a leaked
 * database could be reversed at once. Bound to the claim, so a hash is useless anywhere else.
 */
export function hashCode(secret: string, claimId: string, code: string): string {
  return createHmac("sha256", secret).update(`${claimId}:${code}`).digest("hex");
}

export function codeMatches(expectedHash: string, actualHash: string): boolean {
  const expected = Buffer.from(expectedHash, "hex");
  const actual = Buffer.from(actualHash, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
