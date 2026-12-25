/**
 * What a client agrees to, per channel. The version is stored with every consent event, so change
 * it whenever the wording changes.
 */
import type { ChannelType } from "@/generated/prisma/enums";

export const CONSENT_POLICY_VERSION = "2026-12-invite-1";

export function consentWording(channel: ChannelType, businessName: string): string {
  const medium = channel === "EMAIL" ? "email" : "WhatsApp";
  const stop = channel === "EMAIL" ? "unsubscribe" : "reply STOP";
  return `${businessName} may send me my workout and meal plans by ${medium}. I can ${stop} at any time.`;
}
