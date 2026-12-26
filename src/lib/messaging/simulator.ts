/**
 * Local stand-ins for real providers: each accepted message becomes a JSON file in `dir`.
 * Nothing leaves the machine.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { ChannelType } from "@/generated/prisma/enums";

import type { ChannelProvider } from "./provider";

/**
 * The email simulator is idempotent, like Resend with an Idempotency-Key: a repeat overwrites
 * the same file. The WhatsApp one is not, like the Cloud API: every send is another message.
 */
export function createSimulatorProvider(channel: ChannelType, dir: string): ChannelProvider {
  const idempotent = channel === "EMAIL";
  return {
    idempotent,
    async send(message) {
      const id = idempotent
        ? createHash("sha256").update(message.idempotencyKey).digest("hex").slice(0, 32)
        : randomUUID();
      const providerMessageId = `sim-${channel.toLowerCase()}-${id}`;
      await mkdir(dir, { recursive: true });
      await writeFile(
        path.join(dir, `${providerMessageId}.json`),
        // The bytes of a file stay where they are: its name, type and size are enough to see.
        JSON.stringify(
          {
            channel,
            ...message,
            media: message.media && { ...message.media, bytes: message.media.bytes.length },
          },
          null,
          2,
        ),
        { mode: 0o600 },
      );
      return { providerMessageId };
    },
  };
}
