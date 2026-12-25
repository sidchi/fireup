/**
 * The one way the app sends email. Providers implement this, so callers and tests never depend
 * on a vendor.
 */
export type Email = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

export interface Mailer {
  send(email: Email): Promise<void>;
}
