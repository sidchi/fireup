import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDatabase, type TestDatabase } from "@/test/db";

describe("transaction isolation", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  /** A write made while someone else's transaction is open must not be undone with it. */
  it("keeps an outside write when a concurrent transaction rolls back", async () => {
    let opened!: () => void;
    const isOpen = new Promise<void>((resolve) => (opened = resolve));

    const doomed = db.prisma.$transaction(async (tx) => {
      await tx.user.create({ data: { name: "Inside", role: "CLIENT" } });
      opened();
      // Long enough for the outside write to run now, if nothing makes it wait.
      await new Promise((resolve) => setTimeout(resolve, 50));
      throw new Error("roll back");
    });
    await isOpen;
    // A Prisma promise does not run until something awaits it, so start it here.
    const outside = db.prisma.user
      .create({ data: { name: "Outside", role: "CLIENT" } })
      .then((user) => user.name);

    await expect(doomed).rejects.toThrow("roll back");
    expect(await outside).toBe("Outside");
    expect((await db.prisma.user.findMany()).map((user) => user.name)).toEqual(["Outside"]);
  });
});
