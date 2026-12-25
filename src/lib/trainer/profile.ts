import type { PrismaClient } from "@/generated/prisma/client";
import { app } from "@/lib/app";

import { formatTime, hoursFieldName } from "./business-hours";
import type { FormValues, TrainerProfileInput } from "./profile-form";
import { modernTimeZone } from "./time-zone";

/** The signed-in trainer's own profile, or null before onboarding. */
export function findTrainerProfile(prisma: PrismaClient, userId: string) {
  return prisma.trainerProfile.findUnique({
    where: { userId },
    include: {
      user: { select: { name: true, timeZone: true } },
      businessHours: { orderBy: [{ weekday: "asc" }, { startMinute: "asc" }] },
    },
  });
}

export type StoredTrainerProfile = NonNullable<Awaited<ReturnType<typeof findTrainerProfile>>>;

/**
 * Creates or replaces the profile of `userId`, which must come from the session and never from
 * the request. All or nothing, and safe to repeat. Throws unless the user is a trainer.
 */
export async function saveTrainerProfile(
  prisma: PrismaClient,
  userId: string,
  { name, timeZone, hours, ...fields }: TrainerProfileInput,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    // Updating through the role makes a non-trainer fail here, before any profile exists.
    await tx.user.update({ where: { id: userId, role: "TRAINER" }, data: { name, timeZone } });
    const { id } = await tx.trainerProfile.upsert({
      where: { userId },
      create: { userId, ...fields },
      update: fields,
    });
    await tx.businessHours.deleteMany({ where: { trainerId: id } });
    await tx.businessHours.createMany({
      data: hours.map((interval) => ({ ...interval, trainerId: id })),
    });
  });
}

/** Weekdays 09:00 to 17:00, a starting point a new trainer can edit. */
function defaultHours(): FormValues {
  const values: FormValues = {};
  for (let weekday = 1; weekday <= 5; weekday++) {
    values[hoursFieldName(weekday, 0, "start")] = "09:00";
    values[hoursFieldName(weekday, 0, "end")] = "17:00";
  }
  return values;
}

/** Initial values for the onboarding form, from what sign-up already knows. */
export function newProfileValues(user: { name: string; timeZone: string }): FormValues {
  return {
    name: user.name,
    businessName: "",
    specialty: "TRAINER",
    timeZone: modernTimeZone(user.timeZone),
    tagline: "",
    brandColor: app.themeColor,
    ...defaultHours(),
  };
}

export function storedProfileValues(profile: StoredTrainerProfile): FormValues {
  const values: FormValues = {
    name: profile.user.name,
    businessName: profile.businessName,
    specialty: profile.specialty,
    timeZone: profile.user.timeZone,
    tagline: profile.tagline ?? "",
    brandColor: profile.brandColor,
  };
  const slots = new Map<number, number>();
  for (const { weekday, startMinute, endMinute } of profile.businessHours) {
    const slot = slots.get(weekday) ?? 0;
    slots.set(weekday, slot + 1);
    values[hoursFieldName(weekday, slot, "start")] = formatTime(startMinute);
    values[hoursFieldName(weekday, slot, "end")] = formatTime(endMinute);
  }
  return values;
}
