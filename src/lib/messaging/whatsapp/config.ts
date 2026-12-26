import type { CloudConfig } from "./cloud";

/** The Cloud API settings, or null unless both the token and the number are set. */
export function cloudConfig(env: Record<string, string | undefined>): CloudConfig | null {
  const { WHATSAPP_ACCESS_TOKEN: accessToken, WHATSAPP_PHONE_NUMBER_ID: phoneNumberId } = env;
  if (!accessToken || !phoneNumberId) return null;
  return { accessToken, phoneNumberId, apiVersion: env.WHATSAPP_API_VERSION || undefined };
}
