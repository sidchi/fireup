import { randomUUID } from "node:crypto";

import type { PrismaClient } from "@/generated/prisma/client";
import { recordConsent } from "@/lib/consent";

/** A trainer and one client of theirs with a verified email channel. All values are fake. */
export async function createPair(prisma: PrismaClient) {
  const tag = randomUUID().slice(0, 8);
  const trainer = await prisma.trainerProfile.create({
    data: {
      businessName: `Studio ${tag}`,
      specialty: "TRAINER",
      user: {
        create: { email: `trainer-${tag}@example.com`, name: "Trainer", role: "TRAINER" },
      },
    },
  });
  const user = await prisma.user.create({
    data: { email: `client-${tag}@example.com`, name: "Client", role: "CLIENT" },
  });
  const client = await prisma.clientProfile.create({
    data: { trainerId: trainer.id, userId: user.id },
  });
  const channel = await prisma.channel.create({
    data: {
      userId: user.id,
      type: "EMAIL",
      address: `client-${tag}@example.com`,
      verifiedAt: new Date("2026-01-01T00:00:00Z"),
    },
  });
  return { trainer, user, client, channel };
}

/** `createPair`, where the client has also agreed to be messaged on that channel. */
export async function createConsentedPair(prisma: PrismaClient) {
  const pair = await createPair(prisma);
  await recordConsent(prisma, {
    clientProfileId: pair.client.id,
    channelId: pair.channel.id,
    action: "GRANTED",
    source: "SETTINGS",
    policyVersion: "test-1",
  });
  return pair;
}

/** Counts through Ofcom's fictional mobile range, +447700 900000 to 900999. */
let phones = 0;

/** `createConsentedPair` for a verified WhatsApp channel. */
export async function createWhatsAppPair(prisma: PrismaClient) {
  const pair = await createPair(prisma);
  const channel = await prisma.channel.create({
    data: {
      userId: pair.user.id,
      type: "WHATSAPP",
      address: `+447700900${String(phones++ % 1000).padStart(3, "0")}`,
      verifiedAt: new Date("2026-01-01T00:00:00Z"),
    },
  });
  await recordConsent(prisma, {
    clientProfileId: pair.client.id,
    channelId: channel.id,
    action: "GRANTED",
    source: "SETTINGS",
    policyVersion: "test-1",
  });
  return { ...pair, channel };
}
