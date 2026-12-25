import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { UserRole } from "@/generated/prisma/enums";
import { createTestDatabase, type TestDatabase } from "@/test/db";

import {
  findTrainerProfile,
  newProfileValues,
  saveTrainerProfile,
  storedProfileValues,
} from "./profile";
import { formValues, parseProfile, type FormValues } from "./profile-form";

const valid = (changes: FormValues = {}): FormValues => ({
  ...newProfileValues({ name: "Priya Demo", timeZone: "Asia/Kolkata" }),
  businessName: "Priya Fitness (demo)",
  ...changes,
});

function parsed(changes: FormValues = {}) {
  const result = parseProfile(valid(changes));
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.profile;
}

describe("parseProfile", () => {
  it("trims text, lower-cases the colour and turns a blank tagline into null", () => {
    expect(parsed({ name: "  Priya  ", tagline: "   ", brandColor: "#0F766E" })).toMatchObject({
      name: "Priya",
      tagline: null,
      brandColor: "#0f766e",
      hours: expect.arrayContaining([{ weekday: 1, startMinute: 540, endMinute: 1020 }]),
    });
  });

  it("reports every problem at once, keyed by field", () => {
    const result = parseProfile({
      name: " ",
      businessName: "x".repeat(81),
      specialty: "constructor",
      timeZone: "+05:30",
      tagline: "x".repeat(121),
      brandColor: "#ffff00",
      "hours.3.0.start": "09:00",
    });
    expect(result.ok).toBe(false);
    expect(Object.keys(result.ok ? {} : result.errors).sort()).toEqual([
      "brandColor",
      "businessName",
      "hours.3",
      "name",
      "specialty",
      "tagline",
      "timeZone",
    ]);
  });

  it("ignores uploaded files where text is expected", () => {
    const data = new FormData();
    data.set("name", new Blob(["x"]));
    data.set("businessName", "Studio");
    expect(formValues(data)).toEqual({ businessName: "Studio" });
  });
});

describe("saveTrainerProfile", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  const createUser = (role: UserRole) =>
    db.prisma.user.create({
      data: { email: `${randomUUID()}@example.com`, name: "New", role },
    });

  it("creates the profile, then replaces it and its hours", async () => {
    const { id } = await createUser("TRAINER");
    await saveTrainerProfile(db.prisma, id, parsed());
    await saveTrainerProfile(
      db.prisma,
      id,
      parsed({ specialty: "DIETITIAN", tagline: "Eat well", "hours.1.0.start": "07:00" }),
    );

    const profile = (await findTrainerProfile(db.prisma, id))!;
    expect(profile).toMatchObject({
      specialty: "DIETITIAN",
      tagline: "Eat well",
      user: { name: "Priya Demo", timeZone: "Asia/Kolkata" },
    });
    expect(profile.businessHours).toHaveLength(5);
    expect(profile.businessHours[0]).toMatchObject({ weekday: 1, startMinute: 420 });
    // What the settings form shows parses back to what is stored.
    expect(parseProfile(storedProfileValues(profile))).toMatchObject({
      ok: true,
      profile: { tagline: "Eat well", hours: expect.any(Array) },
    });
  });

  it.each(["CLIENT", "ADMIN"] as const)("refuses a %s and writes nothing", async (role) => {
    const { id } = await createUser(role);
    await expect(saveTrainerProfile(db.prisma, id, parsed())).rejects.toThrow();
    expect(await findTrainerProfile(db.prisma, id)).toBeNull();
    expect(await db.prisma.user.findUniqueOrThrow({ where: { id } })).toMatchObject({
      name: "New",
      timeZone: "UTC",
    });
  });

  it("rolls everything back if the hours cannot be stored", async () => {
    const { id } = await createUser("TRAINER");
    await saveTrainerProfile(db.prisma, id, parsed());
    const bad = { ...parsed({ businessName: "Changed" }), hours: [backwards] };

    await expect(saveTrainerProfile(db.prisma, id, bad)).rejects.toThrow();

    const profile = (await findTrainerProfile(db.prisma, id))!;
    expect(profile.businessName).toBe("Priya Fitness (demo)");
    expect(profile.businessHours).toHaveLength(5);
  });
});

/** Closes before it opens: validation never produces this, so the database must refuse it. */
const backwards = { weekday: 1, startMinute: 600, endMinute: 540 };
