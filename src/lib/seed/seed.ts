import type { PrismaClient } from "@/generated/prisma/client";
import type { UserRole } from "@/generated/prisma/enums";
import { recordConsent } from "@/lib/consent";

import { SEED_CLIENTS, SEED_TRAINERS } from "./data";

export const SEED_POLICY_VERSION = "demo-1";

const DAY_MS = 24 * 60 * 60 * 1000;
/** 07:00 to 19:00. */
const SEED_HOURS = { startMinute: 7 * 60, endMinute: 19 * 60 };

/** Seeding creates sign-in-able demo accounts, so it refuses to run on a production deploy. */
export function assertSeedAllowed(env: Record<string, string | undefined>): void {
  if (env.VERCEL_ENV === "production" || env.NODE_ENV === "production") {
    throw new Error("Refusing to seed demo accounts in production.");
  }
}

/**
 * Creates the synthetic trainers, their clients and one upcoming session each. Safe to re-run:
 * rows are matched on their natural keys and existing ones are left as they are.
 */
export async function seed(prisma: PrismaClient, now: Date = new Date()): Promise<void> {
  for (const client of SEED_CLIENTS) {
    const user = await upsertUser(prisma, client, "CLIENT");
    for (const [type, address] of [
      ["EMAIL", client.email],
      ["WHATSAPP", client.phone],
    ] as const) {
      await prisma.channel.upsert({
        where: { userId_type: { userId: user.id, type } },
        create: { userId: user.id, type, address, verifiedAt: now },
        update: {},
      });
    }
  }

  for (const trainer of SEED_TRAINERS) {
    const user = await upsertUser(prisma, trainer, "TRAINER");
    const profile = await prisma.trainerProfile.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        businessName: trainer.businessName,
        specialty: trainer.specialty,
        tagline: trainer.tagline,
        brandColor: trainer.brandColor,
        businessHours: {
          create: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, ...SEED_HOURS })),
        },
      },
      update: {},
    });
    await seedLibrary(prisma, profile.id, trainer.specialty);
    for (const email of trainer.clients) {
      await seedRelationship(prisma, profile.id, email, trainer.specialty, now);
    }
  }
}

/** A starter library and template, only for a trainer who has none. No video links: a made-up
 * id could point at anyone's video. */
async function seedLibrary(
  prisma: PrismaClient,
  trainerId: string,
  specialty: "TRAINER" | "DIETITIAN",
) {
  if ((await prisma.template.count({ where: { trainerId } })) > 0) return;
  await prisma.$transaction(async (tx) => {
    const entry =
      specialty === "TRAINER"
        ? {
            exerciseId: (
              await tx.exercise.create({
                data: { trainerId, name: "Goblet squat", sets: 3, reps: "10" },
              })
            ).id,
            kind: "EXERCISE" as const,
          }
        : {
            foodId: (
              await tx.food.create({
                data: { trainerId, name: "Vegetable poha", serving: "1 bowl", calories: 250 },
              })
            ).id,
            kind: "FOOD" as const,
          };
    const template = await tx.template.create({
      data: { trainerId, name: "Starter (demo)" },
    });
    await tx.templateItem.create({
      data: { ...entry, templateId: template.id, trainerId, position: 0 },
    });
  });
}

/** A few weekly weigh-ins, only where there are none, so the progress pages have something. */
async function seedMeasurements(prisma: PrismaClient, clientProfileId: string, now: Date) {
  if ((await prisma.measurement.count({ where: { clientProfileId } })) > 0) return;
  await prisma.measurement.createMany({
    data: [724, 719, 721, 715].map((valueTenths, index, all) => ({
      clientProfileId,
      metric: "WEIGHT" as const,
      date: new Date(now.getTime() - 7 * (all.length - index) * DAY_MS).toISOString().slice(0, 10),
      valueTenths,
      recordedBy: "TRAINER" as const,
    })),
  });
}

function upsertUser(
  prisma: PrismaClient,
  person: { name: string; email: string; timeZone: string },
  role: UserRole,
) {
  return prisma.user.upsert({
    where: { email: person.email },
    create: { email: person.email, name: person.name, timeZone: person.timeZone, role },
    update: {},
  });
}

async function seedRelationship(
  prisma: PrismaClient,
  trainerId: string,
  email: string,
  specialty: "TRAINER" | "DIETITIAN",
  now: Date,
) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { email },
    include: { channels: true },
  });
  const client = await prisma.clientProfile.upsert({
    where: { trainerId_userId: { trainerId, userId: user.id } },
    create: { trainerId, userId: user.id },
    update: {},
    include: { plans: true, consentEvents: true },
  });

  for (const channel of user.channels) {
    if (client.consentEvents.some((event) => event.channelId === channel.id)) continue;
    await recordConsent(prisma, {
      clientProfileId: client.id,
      channelId: channel.id,
      action: "GRANTED",
      source: "INVITE_ACCEPTANCE",
      policyVersion: SEED_POLICY_VERSION,
      at: now,
    });
  }

  await seedMeasurements(prisma, client.id, now);

  if (client.plans.length > 0) return;
  const startsAt = new Date(now.getTime() + DAY_MS);
  const content =
    specialty === "TRAINER"
      ? {
          plan: "Foundations (demo)",
          session: "Full body A",
          items: [
            { kind: "EXERCISE" as const, title: "Goblet squat", details: "3 sets of 10" },
            { kind: "EXERCISE" as const, title: "Incline push-up", details: "3 sets of 8" },
          ],
        }
      : {
          plan: "Everyday eating (demo)",
          session: "Breakfast ideas",
          items: [
            { kind: "FOOD" as const, title: "Vegetable poha", details: "1 bowl" },
            { kind: "NOTE" as const, title: "Water with breakfast" },
          ],
        };

  await prisma.plan.create({
    data: {
      clientProfileId: client.id,
      title: content.plan,
      sessions: {
        create: {
          title: content.session,
          // One upcoming date, without a repeating rule.
          occurrences: {
            create: { slotDate: startsAt.toISOString().slice(0, 10), startsAt },
          },
          items: { create: content.items.map((item, position) => ({ ...item, position })) },
        },
      },
    },
  });
}
