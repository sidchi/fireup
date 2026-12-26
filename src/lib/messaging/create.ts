import { DEFAULT_OUTBOX_DIR } from "@/lib/mail/create";

import { createResendProvider } from "./email/resend";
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
 * Like `createMailer`: Resend when configured, and the simulators never run on a deployment.
 * The real WhatsApp adapter is roadmap item 11.
 */
export function createChannelProviders(env: Record<string, string | undefined>): ChannelProviders {
  const { RESEND_API_KEY: apiKey, EMAIL_FROM: from, EMAIL_OUTBOX_DIR: dir } = env;
  const simulate = !env.VERCEL && Boolean(dir || env.NODE_ENV !== "production");
  const simulator = (channel: "EMAIL" | "WHATSAPP") =>
    simulate ? createSimulatorProvider(channel, dir || DEFAULT_OUTBOX_DIR) : unconfigured;
  return {
    EMAIL: apiKey && from ? createResendProvider({ apiKey, from }) : simulator("EMAIL"),
    WHATSAPP: simulator("WHATSAPP"),
  };
}
