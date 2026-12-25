import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { recordConsent } from "@/lib/consent";
import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createPair } from "@/test/factories";

import {
  createInvite,
  findOpenInvite,
  INVITE_DAILY_LIMIT,
  INVITE_MAX_AGE_MS,
  inviteStatus,
  listClients,
  listUnacceptedInvites,
  revokeInvite,
} from "./invites";

const NOW = new Date("2026-03-01T12:00:00Z");
const LATER = new Date(NOW.getTime() + INVITE_MAX_AGE_MS);
const invitee = { name: "Asha", email: "asha@example.com", phone: null };

describe("invites", () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  it("stores only a hash of the token", async () => {
    const { trainer } = await createPair(db.prisma);
    const { id, token } = (await createInvite(db.prisma, trainer.id, invitee, NOW))!;

    const row = await db.prisma.invite.findUniqueOrThrow({ where: { id } });
    expect(Object.values(row)).not.toContain(token);
    expect(await findOpenInvite(db.prisma, token, NOW)).toMatchObject({ id });
    expect(await findOpenInvite(db.prisma, row.tokenHash, NOW)).toBeNull();
  });

  it("stops working at expiry", async () => {
    const { trainer } = await createPair(db.prisma);
    const { token } = (await createInvite(db.prisma, trainer.id, invitee, NOW))!;

    expect(await findOpenInvite(db.prisma, token, LATER)).toBeNull();
    const [row] = await listUnacceptedInvites(db.prisma, trainer.id);
    expect(inviteStatus(row!, NOW)).toBe("PENDING");
    expect(inviteStatus(row!, LATER)).toBe("EXPIRED");
  });

  it("can be revoked only by its own trainer", async () => {
    const { trainer } = await createPair(db.prisma);
    const other = await createPair(db.prisma);
    const { id, token } = (await createInvite(db.prisma, trainer.id, invitee, NOW))!;

    expect(await revokeInvite(db.prisma, other.trainer.id, id, NOW)).toBe(false);
    expect(await findOpenInvite(db.prisma, token, NOW)).not.toBeNull();
    expect(await revokeInvite(db.prisma, trainer.id, id, NOW)).toBe(true);
    expect(await findOpenInvite(db.prisma, token, NOW)).toBeNull();
    expect(await revokeInvite(db.prisma, trainer.id, id, NOW)).toBe(false);
  });

  it("limits how many a trainer can create in a day", async () => {
    const { trainer } = await createPair(db.prisma);
    for (let i = 0; i < INVITE_DAILY_LIMIT.limit; i++) {
      expect(await createInvite(db.prisma, trainer.id, invitee, NOW)).not.toBeNull();
    }
    expect(await createInvite(db.prisma, trainer.id, invitee, NOW)).toBeNull();
  });

  it("shows a trainer only the channels consented to them", async () => {
    const { trainer, user, client, channel } = await createPair(db.prisma);
    await db.prisma.channel.create({
      data: { userId: user.id, type: "WHATSAPP", address: "+12025550111", verifiedAt: NOW },
    });
    await recordConsent(db.prisma, {
      clientProfileId: client.id,
      channelId: channel.id,
      action: "GRANTED",
      source: "SETTINGS",
      policyVersion: "test-1",
    });

    const [listed] = await listClients(db.prisma, trainer.id);
    expect(listed!.channels).toEqual([
      { type: "EMAIL", address: channel.address, status: "CONSENTED" },
    ]);
  });
});
