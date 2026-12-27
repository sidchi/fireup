import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { optOutChannel, sendBlockReason } from "@/lib/consent";
import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createConsentedPair } from "@/test/factories";

import { listConsents, setConsent } from "./consent-settings";

const at = (minute: number) => new Date(Date.UTC(2027, 0, 1, 0, minute));

describe("a client's consent settings", () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  async function pair() {
    const made = await createConsentedPair(db.prisma);
    const target = { clientProfileId: made.client.id, channelId: made.channel.id };
    return { ...made, target, blocked: () => sendBlockReason(db.prisma, target) };
  }

  it("withdraws and restores, keeping the history", async () => {
    const { user, target, blocked } = await pair();
    expect(await setConsent(db.prisma, user.id, target, false, at(1))).toBe("done");
    expect(await blocked()).toBe("NO_CONSENT");
    expect(await setConsent(db.prisma, user.id, target, false, at(2))).toBe("unchanged");
    expect(await setConsent(db.prisma, user.id, target, true, at(3))).toBe("done");
    expect(await blocked()).toBeNull();

    const [consent] = await listConsents(db.prisma, user.id);
    expect(consent).toMatchObject({ allowed: true });
    expect(consent!.history.map((e) => [e.action, e.source])).toEqual([
      ["GRANTED", "SETTINGS"],
      ["REVOKED", "SETTINGS"],
      ["GRANTED", "SETTINGS"],
    ]);
  });

  it("lifts an opt-out for the trainer chosen and no other", async () => {
    const first = await pair();
    const second = await createConsentedPair(db.prisma);
    const also = await db.prisma.clientProfile.create({
      data: { trainerId: second.trainer.id, userId: first.user.id },
    });
    const other = { clientProfileId: also.id, channelId: first.channel.id };
    await setConsent(db.prisma, first.user.id, other, true, at(1));
    await optOutChannel(db.prisma, first.channel.id, "UNSUBSCRIBE_LINK", at(2));
    expect((await listConsents(db.prisma, first.user.id)).map((c) => c.allowed)).toEqual([
      false,
      false,
    ]);

    expect(await setConsent(db.prisma, first.user.id, first.target, true, at(3))).toBe("done");
    expect(await first.blocked()).toBeNull();
    expect(await sendBlockReason(db.prisma, other)).toBe("NO_CONSENT");
  });

  it("changes nothing that belongs to someone else", async () => {
    const mine = await pair();
    const theirs = await pair();
    for (const target of [
      theirs.target,
      { ...mine.target, channelId: theirs.channel.id },
      { ...mine.target, clientProfileId: theirs.client.id },
    ]) {
      expect(await setConsent(db.prisma, mine.user.id, target, false, at(1))).toBe("not-found");
    }
    expect(await theirs.blocked()).toBeNull();
  });
});
