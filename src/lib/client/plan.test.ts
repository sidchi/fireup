import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { OccurrenceStatus } from "@/generated/prisma/enums";
import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createPair } from "@/test/factories";

import { getClientPlan, setDone } from "./plan";

let db: TestDatabase;
beforeAll(async () => {
  db = await createTestDatabase();
});
afterAll(() => db.dispose());

/** 10:00 on Monday 5 January 2026 in Kolkata, which is UTC+05:30. */
const NOW = new Date("2026-01-05T04:30:00Z");

async function client(timeZone = "Asia/Kolkata") {
  const pair = await createPair(db.prisma);
  await db.prisma.user.update({ where: { id: pair.user.id }, data: { timeZone } });
  return pair;
}

async function addDate(
  clientProfileId: string,
  title: string,
  startsAt: string,
  status: OccurrenceStatus = "SCHEDULED",
) {
  const plan = await db.prisma.plan.create({ data: { clientProfileId, title: "Plan" } });
  const session = await db.prisma.session.create({
    data: {
      planId: plan.id,
      title,
      items: { create: { position: 0, kind: "NOTE", title: `${title} note` } },
    },
  });
  const occurrence = await db.prisma.occurrence.create({
    data: {
      sessionId: session.id,
      slotDate: startsAt.slice(0, 10),
      startsAt: new Date(startsAt),
      status,
    },
  });
  return occurrence.id;
}

const titles = (entries: { title: string }[]) => entries.map(({ title }) => title);

describe("getClientPlan", () => {
  it("splits dates by the client's own midnight, not UTC's", async () => {
    const { user, client: profile } = await client();
    // 00:00 and 23:59 on the 5th in Kolkata, then a minute either side.
    await addDate(profile.id, "first", "2026-01-04T18:30:00Z");
    await addDate(profile.id, "last", "2026-01-05T18:29:00Z");
    await addDate(profile.id, "yesterday", "2026-01-04T18:29:00Z");
    await addDate(profile.id, "tomorrow", "2026-01-05T18:30:00Z");

    const plan = await getClientPlan(db.prisma, user.id, NOW);

    expect(plan.date).toBe("2026-01-05");
    expect(plan.endOfDay).toEqual(new Date("2026-01-05T18:30:00Z"));
    expect(titles(plan.today)).toEqual(["first", "last"]);
    expect(titles(plan.history)).toEqual(["yesterday"]);
    expect(plan.next?.title).toBe("tomorrow");
    expect(plan.today[0]?.items.map(({ title }) => title)).toEqual(["first note"]);
  });

  it("ends a 23-hour day when the clocks go forward", async () => {
    const { user } = await client("Europe/London");

    const plan = await getClientPlan(db.prisma, user.id, new Date("2026-03-29T12:00:00Z"));

    expect(plan.endOfDay).toEqual(new Date("2026-03-29T23:00:00Z"));
  });

  it("leaves out skipped dates and anything older than the history window", async () => {
    const { user, client: profile } = await client();
    await addDate(profile.id, "skipped today", "2026-01-05T06:00:00Z", "SKIPPED");
    await addDate(profile.id, "skipped before", "2026-01-02T06:00:00Z", "SKIPPED");
    await addDate(profile.id, "too old", "2025-12-01T06:00:00Z");

    const plan = await getClientPlan(db.prisma, user.id, NOW);

    expect(plan.today).toEqual([]);
    expect(plan.history).toEqual([]);
    expect(plan.next).toBeNull();
  });

  it("gathers a person's trainers and nobody else's sessions", async () => {
    const mine = await client();
    const other = await client();
    const second = await createPair(db.prisma);
    const theirs = await db.prisma.clientProfile.create({
      data: { trainerId: second.trainer.id, userId: mine.user.id },
    });
    await addDate(mine.client.id, "with the first", "2026-01-05T06:00:00Z");
    await addDate(theirs.id, "with the second", "2026-01-05T07:00:00Z");
    await addDate(other.client.id, "someone else's", "2026-01-05T06:00:00Z");

    const plan = await getClientPlan(db.prisma, mine.user.id, NOW);

    expect(titles(plan.today)).toEqual(["with the first", "with the second"]);
    expect(plan.trainers.map(({ clientProfileId }) => clientProfileId)).toEqual([
      mine.client.id,
      theirs.id,
    ]);
    expect(plan.today[1]?.trainer).toBe(second.trainer.businessName);
  });

  it("lets only the last week's history be changed", async () => {
    const { user, client: profile } = await client();
    await addDate(profile.id, "a week ago", "2025-12-29T06:00:00Z");
    await addDate(profile.id, "eight days ago", "2025-12-28T06:00:00Z", "COMPLETED");

    const { history } = await getClientPlan(db.prisma, user.id, NOW);

    expect(history.map(({ title, done, canChange }) => [title, done, canChange])).toEqual([
      ["a week ago", false, true],
      ["eight days ago", true, false],
    ]);
  });
});

describe("setDone", () => {
  const read = (id: string) =>
    db.prisma.occurrence.findUniqueOrThrow({
      where: { id },
      select: { status: true, completedAt: true },
    });

  it("ticks and unticks, keeping the first time on a double tap", async () => {
    const { user, client: profile } = await client();
    const id = await addDate(profile.id, "legs", "2026-01-05T06:00:00Z");

    expect(await setDone(db.prisma, user.id, id, true, NOW)).toBe(true);
    expect(await setDone(db.prisma, user.id, id, true, new Date("2026-01-05T09:00:00Z"))).toBe(
      false,
    );
    expect(await read(id)).toEqual({ status: "COMPLETED", completedAt: NOW });

    expect(await setDone(db.prisma, user.id, id, false, NOW)).toBe(true);
    expect(await read(id)).toEqual({ status: "SCHEDULED", completedAt: null });
  });

  it.each([
    ["a later day", "2026-01-05T18:30:00Z", "SCHEDULED"],
    ["older than a week", "2025-12-28T06:00:00Z", "SCHEDULED"],
    ["skipped", "2026-01-05T06:00:00Z", "SKIPPED"],
  ] as const)("refuses a date that is %s", async (_label, startsAt, status) => {
    const { user, client: profile } = await client();
    const id = await addDate(profile.id, "legs", startsAt, status);

    expect(await setDone(db.prisma, user.id, id, true, NOW)).toBe(false);
    expect(await setDone(db.prisma, user.id, id, false, NOW)).toBe(false);
    expect((await read(id)).status).toBe(status);
  });

  it("does not touch another client's date", async () => {
    const mine = await client();
    const other = await client();
    const id = await addDate(other.client.id, "legs", "2026-01-05T06:00:00Z");

    expect(await setDone(db.prisma, mine.user.id, id, true, NOW)).toBe(false);
    expect((await read(id)).status).toBe("SCHEDULED");
  });
});
