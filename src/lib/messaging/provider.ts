/**
 * The one way the app sends a queued message. Each channel has an adapter behind this
 * interface, so the queue never depends on a vendor.
 */
import type { ChannelType } from "@/generated/prisma/enums";

export type OutboundMessage = {
  /** Stable across retries. An idempotent provider uses it to drop repeats. */
  idempotencyKey: string;
  to: string;
  subject: string | null;
  body: string;
  /** Email only. */
  html: string | null;
  /** Email only: where a one-click unsubscribe (RFC 8058) is posted. */
  unsubscribeUrl: string | null;
  /** WhatsApp only: set when the 24-hour window is closed, so `body` may not be sent as is. */
  template: TemplateUse | null;
  /** WhatsApp only: a file that goes with the message. */
  media: MediaFile | null;
};

/** An approved WhatsApp template and the values for its body variables. */
export type TemplateUse = { name: string; language: string; params: string[] };

export type MediaFile = { bytes: Uint8Array<ArrayBuffer>; contentType: string; fileName: string };

export interface ChannelProvider {
  /**
   * True only if sending the same `idempotencyKey` again can never deliver a second copy. It
   * decides whether a send with an unknown outcome is safe to repeat.
   */
  readonly idempotent: boolean;
  /** Resolves once the provider has accepted the message. */
  send(message: OutboundMessage): Promise<{ providerMessageId: string }>;
}

export type ChannelProviders = Record<ChannelType, ChannelProvider>;

/**
 * - `transient`: certainly not accepted, and worth trying again (rate limit, outage).
 * - `permanent`: refused, and it would be refused again (bad address, bad request).
 * - `unknown`: it may or may not have been accepted (timeout after the request left).
 */
export type FailureKind = "transient" | "permanent" | "unknown";

/** What an adapter throws. Anything else a send throws is treated as `unknown`. */
export class ProviderError extends Error {
  constructor(
    readonly kind: FailureKind,
    /** Short and safe to store and log, such as "http-429". No addresses or content. */
    readonly code: string,
  ) {
    super(`Send failed (${kind}): ${code}`);
    this.name = "ProviderError";
  }
}
