import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { OccurrenceStatus } from "@/generated/prisma/enums";
import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createPair } from "@/test/factories";

import { parseMeasurements } from "./measurement-forms";
import {
  type Actor,
  deleteMeasurement,
  describeChange,
  listSeries,
  saveMeasurements,
} from "./measurements";
import { getAdherence } from "./queries";
import { submitMeasurements } from "./submit";

let db: TestDatabase;
beforeAll(async () => {
  db = await createTestDatabase();
});
afterAll(() => db.dispose());

/** 10:00 on Monday 5 January 2026 in Kolkata. */
const NOW = new Date("2026-01-05T04:30:00Z");

async function setup() {
  const { trainer, user, client } = await createPair(db.prisma);
  await db.prisma.user.update({ where: { id: user.id }, data: { timeZone: "Asia/Kolkata" } });
  const asClient: Actor = { role: "CLIENT", userId: user.id };
  const asTrainer: Actor = { role: "TRAINER", trainerId: trainer.id };
  return { trainer, user, client, asClient, asTrainer };
}

const weight = (date: string, valueTenths: number) => ({
  date,
  values: [{ metric: "WEIGHT" as const, valueTenths }],
});

const readValues = async (clientProfileId: string) =>
  (
    await db.prisma.measurement.findMany({
      where: { clientProfileId },
      orderBy: [{ date: "asc" }, { metric: "asc" }],
    })
  ).map(({ date, metric, valueTenths, recordedBy }) => [date, metric, valueTenths, recordedBy]);

describe("parseMeasurements", () => {
  const today = "2026-01-05";

  it("keeps the filled fields, in tenths", () => {
    expect(
      parseMeasurements({ date: today, weight: "72.46", bodyFat: "20", waist: "" }, today),
    ).toEqual({
      ok: true,
      value: {
        date: today,
        values: [
          { metric: "WEIGHT", valueTenths: 725 },
          { metric: "BODY_FAT", valueTenths: 200 },
        ],
      },
    });
  });

  it.each([
    ["a future date", { date: "2026-01-06", weight: "70" }, "date"],
    ["a date over a year old", { date: "2025-01-04", weight: "70" }, "date"],
    ["a date that does not exist", { date: "2025-02-29", weight: "70" }, "date"],
    ["no date", { weight: "70" }, "date"],
    ["pounds typed as kilograms", { date: today, weight: "900" }, "weight"],
    ["text", { date: today, hips: "ninety" }, "hips"],
    ["nothing measured", { date: today }, "form"],
  ])("rejects %s", (_label, values, field) => {
    const result = parseMeasurements(values as Record<string, string>, today);

    expect(result).toMatchObject({ ok: false, errors: { [field]: expect.any(String) } });
  });
});

describe("measurements", () => {
  it("replaces a day's value and lists each metric oldest first", async () => {
    const { client, asClient } = await setup();
    await saveMeasurements(db.prisma, asClient, client.id, weight("2026-01-04", 720));
    await saveMeasurements(db.prisma, asClient, client.id, weight("2026-01-01", 731));
    await saveMeasurements(db.prisma, asClient, client.id, weight("2026-01-04", 719));

    const [series, ...others] = await listSeries(db.prisma, asClient, client.id);

    expect(others).toEqual([]);
    expect(series!.points.map(({ date, valueTenths }) => [date, valueTenths])).toEqual([
      ["2026-01-01", 731],
      ["2026-01-04", 719],
    ]);
    expect(describeChange(series!)).toBe("−1.2 kg");
  });

  it("lets a client correct their trainer's entry, but not the other way round", async () => {
    const { client, asClient, asTrainer } = await setup();
    await saveMeasurements(db.prisma, asTrainer, client.id, weight("2026-01-01", 700));
    await saveMeasurements(db.prisma, asTrainer, client.id, weight("2026-01-01", 701));
    await saveMeasurements(db.prisma, asClient, client.id, weight("2026-01-01", 702));

    const result = await saveMeasurements(db.prisma, asTrainer, client.id, {
      date: "2026-01-01",
      // The free metric must not be saved either.
      values: [
        { metric: "WAIST", valueTenths: 800 },
        { metric: "WEIGHT", valueTenths: 999 },
      ],
    });

    expect(result).toBe("client-recorded");
    expect(await readValues(client.id)).toEqual([["2026-01-01", "WEIGHT", 702, "CLIENT"]]);
  });

  it("keeps each relationship to itself", async () => {
    const mine = await setup();
    const other = await setup();
    await saveMeasurements(db.prisma, mine.asClient, mine.client.id, weight("2026-01-01", 700));
    const { id } = await db.prisma.measurement.findFirstOrThrow({
      where: { clientProfileId: mine.client.id },
    });

    for (const actor of [other.asClient, other.asTrainer]) {
      expect(
        await saveMeasurements(db.prisma, actor, mine.client.id, weight("2026-01-02", 1)),
      ).toBe("not-found");
      expect(await listSeries(db.prisma, actor, mine.client.id)).toEqual([]);
      expect(await deleteMeasurement(db.prisma, actor, id)).toBe(false);
    }
    expect(await readValues(mine.client.id)).toHaveLength(1);
  });

  it("lets a trainer delete only their own entries, and a client any", async () => {
    const { client, asClient, asTrainer } = await setup();
    await saveMeasurements(db.prisma, asClient, client.id, weight("2026-01-01", 700));
    await saveMeasurements(db.prisma, asTrainer, client.id, weight("2026-01-02", 701));
    const [byClient, byTrainer] = await db.prisma.measurement.findMany({
      where: { clientProfileId: client.id },
      orderBy: { date: "asc" },
    });

    expect(await deleteMeasurement(db.prisma, asTrainer, byClient!.id)).toBe(false);
    expect(await deleteMeasurement(db.prisma, asTrainer, byTrainer!.id)).toBe(true);
    expect(await deleteMeasurement(db.prisma, asClient, byClient!.id)).toBe(true);
  });

  it("goes when the relationship does", async () => {
    const { client, asClient } = await setup();
    await saveMeasurements(db.prisma, asClient, client.id, weight("2026-01-01", 700));

    await db.prisma.clientProfile.delete({ where: { id: client.id } });

    expect(await readValues(client.id)).toEqual([]);
  });
});

describe("submitMeasurements", () => {
  const form = (fields: Record<string, string>) => {
    const data = new FormData();
    for (const [name, value] of Object.entries(fields)) data.set(name, value);
    return data;
  };

  it("dates the entry by the client's day, keeping only the date afterwards", async () => {
    const { client, asTrainer } = await setup();
    // 00:30 on the 6th in Kolkata, still the 5th in UTC.
    const now = new Date("2026-01-05T19:00:00Z");

    const result = await submitMeasurements(
      db.prisma,
      asTrainer,
      form({ id: client.id, date: "2026-01-06", weight: "70" }),
      now,
    );

    expect(result).toEqual({ values: { date: "2026-01-06" }, errors: {}, saved: true });
  });

  it("returns what was typed with the reason", async () => {
    const { client, asClient } = await setup();

    const result = await submitMeasurements(
      db.prisma,
      asClient,
      form({ id: client.id, date: "2026-01-05", weight: "7" }),
      NOW,
    );

    expect(result.saved).toBe(false);
    expect(result.values.weight).toBe("7");
    expect(result.errors.weight).toBeDefined();
  });

  it("refuses another person's relationship", async () => {
    const mine = await setup();
    const other = await setup();

    const result = await submitMeasurements(
      db.prisma,
      mine.asClient,
      form({ id: other.client.id, date: "2026-01-05", weight: "70" }),
      NOW,
    );

    expect(result.errors.form).toMatch(/no longer available/);
  });
});

describe("getAdherence", () => {
  async function addDate(clientProfileId: string, startsAt: string, status: OccurrenceStatus) {
    const plan = await db.prisma.plan.create({ data: { clientProfileId, title: "Plan" } });
    const session = await db.prisma.session.create({ data: { planId: plan.id, title: "Legs" } });
    await db.prisma.occurrence.create({
      data: {
        sessionId: session.id,
        slotDate: startsAt.slice(0, 10),
        startsAt: new Date(startsAt),
        status,
      },
    });
  }

  it("counts in the client's zone, without skipped dates", async () => {
    const { client, asClient } = await setup();
    // 00:30 on the 4th in Kolkata, though still the 3rd in UTC.
    await addDate(client.id, "2026-01-03T19:00:00Z", "COMPLETED");
    await addDate(client.id, "2026-01-03T06:00:00Z", "SKIPPED");
    await addDate(client.id, "2026-01-02T06:00:00Z", "SCHEDULED");

    const summary = await getAdherence(db.prisma, asClient, { timeZone: "Asia/Kolkata" }, NOW);

    expect(summary.last7).toEqual({ done: 1, due: 2 });
    expect(summary.currentStreak).toBe(1);
  });

  it("shows a trainer only their own plans, and the client all of theirs", async () => {
    const mine = await setup();
    const second = await createPair(db.prisma);
    const theirs = await db.prisma.clientProfile.create({
      data: { trainerId: second.trainer.id, userId: mine.user.id },
    });
    await addDate(mine.client.id, "2026-01-02T06:00:00Z", "COMPLETED");
    await addDate(theirs.id, "2026-01-02T07:00:00Z", "SCHEDULED");
    const zone = { timeZone: "Asia/Kolkata" };

    const trainer = await getAdherence(db.prisma, mine.asTrainer, zone, NOW);
    const client = await getAdherence(db.prisma, mine.asClient, zone, NOW);
    const prying = await getAdherence(
      db.prisma,
      mine.asTrainer,
      { ...zone, clientProfileId: theirs.id },
      NOW,
    );

    expect(trainer.last30).toEqual({ done: 1, due: 1 });
    expect(client.last30).toEqual({ done: 1, due: 2 });
    expect(prying.last30).toEqual({ done: 0, due: 0 });
  });
});
