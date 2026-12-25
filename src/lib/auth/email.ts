/** Addresses are stored and compared lower-cased (see the User model). */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
