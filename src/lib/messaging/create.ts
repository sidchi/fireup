import { DEFAULT_OUTBOX_DIR } from "@/lib/mail/create";

import { type ChannelProvider, type ChannelProviders, ProviderError } from "./provider";
import { createSimulatorProvider } from "./simulator";

const unconfigured: ChannelProvider = {
  idempotent: false,
  async send() {
    // Transient: the message waits for the configuration to be fixed, until it expires.
    throw new ProviderError("transient", "not-configured");
  },
};

/**
 * Like `createMailer`, the simulators never run on a deployment. Real adapters arrive with the
 * email (roadmap item 10) and WhatsApp (item 11) channels.
 */
export function createChannelProviders(env: Record<string, string | undefined>): ChannelProviders {
  const dir = env.EMAIL_OUTBOX_DIR;
  if (!env.VERCEL && (dir || env.NODE_ENV !== "production")) {
    const outbox = dir || DEFAULT_OUTBOX_DIR;
    return {
      EMAIL: createSimulatorProvider("EMAIL", outbox),
      WHATSAPP: createSimulatorProvider("WHATSAPP", outbox),
    };
  }
  return { EMAIL: unconfigured, WHATSAPP: unconfigured };
}
