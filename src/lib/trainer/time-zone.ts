/**
 * Time zones are stored as IANA names, never as offsets: an offset is wrong for half the year
 * wherever clocks change.
 */

/** ICU still lists some zones under names their residents no longer use. */
const MODERN_NAMES: Record<string, string> = {
  "America/Godthab": "America/Nuuk",
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Europe/Kiev": "Europe/Kyiv",
};

const NAME_SHAPE = /^(UTC|[A-Za-z_]+(\/[A-Za-z0-9_+-]+)+)$/;

export function modernTimeZone(name: string): string {
  return MODERN_NAMES[name] ?? name;
}

/** True for a named zone this runtime can format with. Offsets such as "+05:30" are refused. */
export function isTimeZone(name: string): boolean {
  if (!NAME_SHAPE.test(name)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** Choices for a time zone picker, keeping `current` even if this runtime does not list it. */
export function timeZoneOptions(current?: string): string[] {
  const names = new Set(["UTC", ...Intl.supportedValuesOf("timeZone").map(modernTimeZone)]);
  if (current) names.add(current);
  return [...names].sort();
}
