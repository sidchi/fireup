import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createPair } from "@/test/factories";

import type { ScheduleInput } from "./forms";
import {
  extendSchedules,
  findSchedule,
  listWeek,
  moveOccurrence,
  saveSchedule,
  setSkipped,
  stopSchedule,
} from "./schedules";

let db: TestDatabase;
beforeAll(async () => {
  db = await createTestDatabase();
});
afterAll(() => db.dispose());

const NOW = new Date("2026-03-02T12:00:00Z"); // Monday
const LATER = new Date("2026-03-10T12:00:00Z"); // the Tuesday of the week after

/** Mondays at 07:00. */
const weekly: ScheduleInput = {
  frequency: "WEEKLY",
  startDate: "2026-03-02",
  minute: 420,
  weekdays: 1,
  intervalWeeks: 1,
  untilDate: null,
};
const once: ScheduleInput = { ...weekly, frequency: "ONCE", startDate: "2026-03-05", weekdays: 0 };

async function setUp(clientZone = "Europe/London") {
  const { trainer, user, client } = await createPair(db.prisma);
  await db.prisma.user.update({ where: { id: user.id }, data: { timeZone: clientZone } });
  const session = await db.prisma.session.create({
    data: { title: "Day A", plan: { create: { clientProfileId: client.id, title: "Base" } } },
  });
  return { trainerId: trainer.id, clientId: client.id, sessionId: session.id };
}

type Ids = { trainerId: string; sessionId: string };

const save = ({ trainerId, sessionId }: Ids, input = weekly, now = NOW) =>
  saveSchedule(db.prisma, trainerId, sessionId, input, now);

const all = ({ sessionId }: Ids) =>
  db.prisma.occurrence.findMany({ where: { sessionId }, orderBy: { startsAt: "asc" } });

const summary = async (ids: Ids) =>
  (await all(ids)).map((o) => `${o.startsAt.toISOString().slice(0, 16)} ${o.status}`);

describe("saveSchedule", () => {
  it("writes eight weeks of dates in the client's zone", async () => {
    const ids = await setUp("Asia/Kolkata");
    expect(await save(ids)).toBe("saved");
    const found = await findSchedule(db.prisma, ids.trainerId, ids.sessionId, NOW);
    expect(found!.rule).toMatchObject({ timeZone: "Asia/Kolkata", minute: 420, revision: 0 });
    expect(found!.upcoming).toHaveLength(8);
    expect(found!.upcoming[0]!.startsAt.toISOString()).toBe("2026-03-09T01:30:00.000Z");
  });

  it("changes only the future, and leaves skipped dates skipped", async () => {
    const ids = await setUp();
    await save(ids);
    const [first, second] = await all(ids);
    await setSkipped(db.prisma, ids.trainerId, second!.id, true, NOW);

    // By LATER the 9th has passed. The new time applies from the 23rd; the 16th stays skipped.
    expect(await save(ids, { ...weekly, minute: 480 }, LATER)).toBe("saved");
    expect((await summary(ids)).slice(0, 4)).toEqual([
      "2026-03-09T07:00 SCHEDULED",
      "2026-03-16T07:00 SKIPPED",
      "2026-03-23T08:00 SCHEDULED",
      // Clocks went forward in London.
      "2026-03-30T07:00 SCHEDULED",
    ]);
    expect((await all(ids))[0]!.id).toBe(first!.id);
  });

  it("replaces a repeating schedule with a one-off", async () => {
    const ids = await setUp();
    await save(ids);
    expect(await save(ids, once)).toBe("saved");
    expect(await summary(ids)).toEqual(["2026-03-05T07:00 SCHEDULED"]);
    expect(await extendSchedules(db.prisma, ids.trainerId, LATER)).toBe(0);
  });

  it("refuses a schedule that would never happen, changing nothing", async () => {
    const ids = await setUp();
    await save(ids, once);
    expect(await save(ids, { ...once, startDate: "2026-03-01" })).toBe("no-dates");
    expect(await save(ids, { ...weekly, untilDate: "2026-03-02" })).toBe("no-dates");
    // That date has already happened; a second one cannot be added on it.
    expect(await save(ids, { ...once, minute: 1200 }, LATER)).toBe("no-dates");
    expect(await save(ids, { ...once, minute: 1200 }, new Date("2026-03-05T08:00Z"))).toBe(
      "date-taken",
    );
    expect(await summary(ids)).toEqual(["2026-03-05T07:00 SCHEDULED"]);
  });
});

describe("extendSchedules", () => {
  it("writes the dates of a schedule that starts beyond the window, once they come into it", async () => {
    const ids = await setUp();
    const distant = { ...weekly, startDate: "2026-07-06", untilDate: "2026-07-13" };
    expect(await save(ids, distant)).toBe("saved");
    expect(await all(ids)).toHaveLength(0);
    expect(await extendSchedules(db.prisma, ids.trainerId, new Date("2026-06-01T00:00Z"))).toBe(2);
  });

  it("moves the window forward once, keeping skips and moves", async () => {
    const ids = await setUp();
    await save(ids);
    const [first, second] = await all(ids);
    await setSkipped(db.prisma, ids.trainerId, first!.id, true, NOW);
    await moveOccurrence(
      db.prisma,
      ids.trainerId,
      second!.id,
      { date: "2026-03-17", minute: 600 },
      NOW,
    );

    const soon = new Date("2026-03-23T12:00:00Z");
    expect(await extendSchedules(db.prisma, ids.trainerId, soon)).toBe(3);
    expect(await extendSchedules(db.prisma, ids.trainerId, soon)).toBe(0);
    const dates = await summary(ids);
    expect(dates).toHaveLength(11);
    expect(dates.slice(0, 2)).toEqual(["2026-03-09T07:00 SKIPPED", "2026-03-17T10:00 SCHEDULED"]);
  });

  it("does not duplicate dates when two requests run together", async () => {
    const ids = await setUp();
    await save(ids);
    const soon = new Date("2026-03-23T12:00:00Z");
    await Promise.all([
      extendSchedules(db.prisma, ids.trainerId, soon),
      extendSchedules(db.prisma, ids.trainerId, soon),
    ]);
    expect(await all(ids)).toHaveLength(11);
  });
});

describe("one date", () => {
  it("can be skipped, restored and moved only while it is still to come", async () => {
    const ids = await setUp();
    await save(ids, once);
    const [{ id } = { id: "" }] = await all(ids);
    const to = { date: "2026-03-20", minute: 600 };
    const skip = (skipped: boolean, now = NOW) =>
      setSkipped(db.prisma, ids.trainerId, id, skipped, now);
    const move = (target = to, now = NOW) =>
      moveOccurrence(db.prisma, ids.trainerId, id, target, now);

    expect(await skip(true, LATER)).toMatchObject({ changed: false });
    expect(await move(to, LATER)).toMatchObject({ changed: false });
    expect(await move({ date: "2026-03-01", minute: 600 })).toMatchObject({ changed: false });
    expect(await skip(true)).toEqual({ sessionId: ids.sessionId, changed: true });
    expect(await move()).toMatchObject({ changed: false });
    expect(await skip(false)).toMatchObject({ changed: true });
    expect(await move()).toMatchObject({ changed: true });
    expect((await all(ids))[0]).toMatchObject({ slotDate: "2026-03-05", moved: true });
    expect(await summary(ids)).toEqual(["2026-03-20T10:00 SCHEDULED"]);
  });
});

describe("stopSchedule", () => {
  it("removes the rule and future dates, keeping history", async () => {
    const ids = await setUp();
    await save(ids);
    await stopSchedule(db.prisma, ids.trainerId, ids.sessionId, LATER);
    expect(await summary(ids)).toEqual(["2026-03-09T07:00 SCHEDULED"]);
    expect(await db.prisma.schedule.count({ where: { sessionId: ids.sessionId } })).toBe(0);
  });

  it("keeps a date the client has already ticked off, even one still to come", async () => {
    const ids = await setUp();
    await save(ids);
    await db.prisma.occurrence.updateMany({
      where: { sessionId: ids.sessionId, slotDate: "2026-03-16" },
      data: { status: "COMPLETED", completedAt: LATER },
    });
    await stopSchedule(db.prisma, ids.trainerId, ids.sessionId, LATER);
    expect(await summary(ids)).toEqual([
      "2026-03-09T07:00 SCHEDULED",
      "2026-03-16T07:00 COMPLETED",
    ]);
  });
});

describe("listWeek", () => {
  it("shows a week in the trainer's zone, optionally for one client", async () => {
    const ids = await setUp();
    // 20:00 on Sunday in London is Monday 01:30 in Kolkata.
    await save(ids, { ...once, startDate: "2026-03-08", minute: 1200 });
    const week = (monday: string, nextMonday: string, clientId?: string) =>
      listWeek(
        db.prisma,
        ids.trainerId,
        { monday, nextMonday, timeZone: "Asia/Kolkata" },
        clientId,
      );
    expect(await week("2026-03-02", "2026-03-09")).toHaveLength(0);
    expect(await week("2026-03-09", "2026-03-16")).toHaveLength(1);
    expect(await week("2026-03-09", "2026-03-16", ids.clientId)).toHaveLength(1);
    expect(await week("2026-03-09", "2026-03-16", "someone-else")).toHaveLength(0);
  });
});

describe("another trainer", () => {
  it("can neither see nor change the schedule", async () => {
    const mine = await setUp();
    const intruder = (await setUp()).trainerId;
    await save(mine);
    const [{ id } = { id: "" }] = await all(mine);
    const before = await summary(mine);

    expect(await findSchedule(db.prisma, intruder, mine.sessionId, NOW)).toBeNull();
    expect(await save({ ...mine, trainerId: intruder }, once)).toBe("not-found");
    expect(await setSkipped(db.prisma, intruder, id, true, NOW)).toBeNull();
    expect(
      await moveOccurrence(db.prisma, intruder, id, { date: "2026-03-20", minute: 1 }, NOW),
    ).toBeNull();
    await stopSchedule(db.prisma, intruder, mine.sessionId, NOW);
    expect(await extendSchedules(db.prisma, intruder, LATER)).toBe(0);
    expect(await summary(mine)).toEqual(before);
  });
});
