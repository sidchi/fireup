/** Reading Meta's webhook JSON, which is untrusted: every field may be missing or anything. */
export type Raw = Record<string, unknown>;

export const object = (value: unknown): Raw =>
  typeof value === "object" && value !== null ? (value as Raw) : {};
export const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.map(object) : []);
export const string = (value: unknown) => (typeof value === "string" ? value : null);

/** Meta sends Unix seconds, as a string. */
export function time(value: unknown): Date | null {
  const date = new Date(Number(string(value) ?? Number.NaN) * 1000);
  return Number.isNaN(date.getTime()) ? null : date;
}
