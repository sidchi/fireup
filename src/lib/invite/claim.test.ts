import { randomInt, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { sendBlockReason } from "@/lib/consent";
import type { Email } from "@/lib/mail/mailer";
import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createPair } from "@/test/factories";

import { CODE_MAX_AGE_MS, CODE_MAX_ATTEMPTS } from "./code";
import { ADDRESS_SEND_LIMIT, completeClaim, startClaim } from "./claim";
import type { ClaimChannel } from "./forms";
import { createInvite, findOpenInvite, revokeInvite } from "./invites";

const NOW = new Date("2026-03-01T12:00:00Z");
const SECRET = "test-secret";

/** Fresh fake addresses per test, so rate limits and uniqueness do not leak between them. */
function addresses() {
  return {
    email: `invitee-${randomUUID().slice(0, 8)}@example.com`,
    phone: `+1999${randomInt(1_000_000, 10_000_000)}`,
  };
}

const email = (address: string, consented = true): ClaimChannel => ({
  type: "EMAIL",
  address,
  consented,
});
const whatsApp = (address: string, consented = true): ClaimChannel => ({
  type: "WHATSAPP",
  address,
  consented,
});

describe("accepting an invite", () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  /** A trainer's invite and simulated senders that remember the last code per address. */
  async function setUp(invitee: { email?: string; phone?: string } = addresses()) {
    const { trainer } = await createPair(db.prisma);
    const { id, token } = (await createInvite(
      db.prisma,
      trainer.id,
      { name: "Asha", email: invitee.email ?? null, phone: invitee.phone ?? null },
      NOW,
    ))!;

    const sent = new Map<string, string>();
    const senders = {
      mailer: {
        async send({ to, text }: Email) {
          sent.set(to, text.match(/\d{6}/)![0]);
        },
      },
      whatsApp: {
        async sendCode(to: string, code: string) {
          sent.set(to, code);
        },
      },
    };
    const start = (channels: ClaimChannel[], now = NOW) =>
      startClaim(
        db.prisma,
        { senders, secret: SECRET },
        token,
        { name: "Asha", timeZone: "Asia/Kolkata", channels },
        now,
      );
    const complete = (claimId: string, codes: { EMAIL?: string; WHATSAPP?: string }, now = NOW) =>
      completeClaim(db.prisma, { secret: SECRET }, token, claimId, codes, now);
    /** Both steps with the right codes. */
    const accept = async (channels: ClaimChannel[]) => {
      const started = await start(channels);
      if (started.status !== "sent") throw new Error(started.status);
      return complete(
        started.claimId,
        Object.fromEntries(channels.map(({ type, address }) => [type, sent.get(address)])),
      );
    };
    const claimId = async (channels: ClaimChannel[]) => {
      const started = await start(channels);
      if (started.status !== "sent") throw new Error(started.status);
      return started.claimId;
    };
    return { trainer, id, token, sent, senders, start, complete, accept, claimId };
  }

  const clientsOf = (trainerId: string, address: string) =>
    db.prisma.clientProfile.findMany({
      where: { trainerId, user: { channels: { some: { address } } } },
      include: { user: true, invite: true },
    });

  it("creates a client with verified channels and consent only where ticked", async () => {
    const who = addresses();
    const { trainer, id, accept } = await setUp(who);

    expect(await accept([email(who.email), whatsApp(who.phone, false)])).toEqual({
      status: "accepted",
    });

    const [client] = await clientsOf(trainer.id, who.email);
    expect(client!.user).toMatchObject({
      name: "Asha",
      email: who.email,
      role: "CLIENT",
      timeZone: "Asia/Kolkata",
    });
    expect(client!.invite).toMatchObject({ id, claimId: null });
    const channels = await db.prisma.channel.findMany({
      where: { userId: client!.userId },
      orderBy: { address: "asc" },
    });
    const reasons = Object.fromEntries(
      await Promise.all(
        channels.map(async (channel) => [
          channel.type,
          await sendBlockReason(db.prisma, {
            clientProfileId: client!.id,
            channelId: channel.id,
          }),
        ]),
      ),
    );
    expect(reasons).toEqual({ EMAIL: null, WHATSAPP: "NO_CONSENT" });
    expect(await db.prisma.inviteVerification.count({ where: { inviteId: id } })).toBe(0);
  });

  it("works once", async () => {
    const who = addresses();
    const { token, start, accept } = await setUp(who);
    await accept([email(who.email)]);

    expect(await findOpenInvite(db.prisma, token, NOW)).toBeNull();
    expect(await start([email(who.email)])).toEqual({ status: "invalid-link" });
  });

  it("requires one of the invited addresses", async () => {
    const who = addresses();
    const { start, sent } = await setUp({ email: who.email });
    expect(await start([email(addresses().email), whatsApp(who.phone)])).toEqual({
      status: "wrong-address",
    });
    expect(sent.size).toBe(0);
  });

  it("creates nothing until every address is proven", async () => {
    const who = addresses();
    const { trainer, sent, complete, claimId } = await setUp(who);
    const claim = await claimId([email(who.email), whatsApp(who.phone)]);

    expect(await complete(claim, { EMAIL: sent.get(who.email), WHATSAPP: "nope" })).toEqual({
      status: "wrong-code",
      channels: { WHATSAPP: "wrong" },
    });
    expect(await db.prisma.clientProfile.count({ where: { trainerId: trainer.id } })).toBe(1);
    // The email stays proven; only the other code is still needed.
    expect(await complete(claim, { WHATSAPP: sent.get(who.phone) })).toEqual({
      status: "accepted",
    });
  });

  it("locks a code after too many guesses, even if the last is right", async () => {
    const who = addresses();
    const { sent, complete, claimId } = await setUp(who);
    const claim = await claimId([email(who.email)]);

    await Promise.all(
      Array.from({ length: CODE_MAX_ATTEMPTS }, () => complete(claim, { EMAIL: "wrong" })),
    );
    expect(await complete(claim, { EMAIL: sent.get(who.email) })).toEqual({
      status: "wrong-code",
      channels: { EMAIL: "expired" },
    });
  });

  it("expires codes", async () => {
    const who = addresses();
    const { sent, complete, claimId } = await setUp(who);
    const claim = await claimId([email(who.email)]);

    const late = new Date(NOW.getTime() + CODE_MAX_AGE_MS);
    expect(await complete(claim, { EMAIL: sent.get(who.email) }, late)).toMatchObject({
      channels: { EMAIL: "expired" },
    });
  });

  it("does not let a second submission complete the first", async () => {
    const who = addresses();
    const { sent, complete, claimId } = await setUp(who);
    const first = await claimId([email(who.email)]);
    const code = sent.get(who.email);
    await claimId([email(who.email), whatsApp(addresses().phone)]);

    expect(await complete(first, { EMAIL: code })).toEqual({ status: "stale" });
  });

  it("limits how often one address is sent a code", async () => {
    const who = addresses();
    const { start } = await setUp(who);
    for (let i = 0; i < ADDRESS_SEND_LIMIT.limit; i++) {
      expect(await start([email(who.email)])).toMatchObject({ status: "sent" });
    }
    expect(await start([email(who.email)])).toEqual({ status: "rate-limited" });
  });

  it("reports a delivery failure without logging the address", async () => {
    const who = addresses();
    const { token, senders } = await setUp(who);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = {
      ...senders,
      mailer: { send: () => Promise.reject(new Error(`cannot reach ${who.email}`)) },
    };

    const result = await startClaim(
      db.prisma,
      { senders: failing, secret: SECRET },
      token,
      { name: "Asha", timeZone: "UTC", channels: [email(who.email)] },
      NOW,
    );

    expect(result).toEqual({ status: "send-failed" });
    expect(String(log.mock.calls)).not.toContain(who.email);
  });

  it("cannot be completed once revoked", async () => {
    const who = addresses();
    const { trainer, id, sent, complete, claimId } = await setUp(who);
    const claim = await claimId([email(who.email)]);
    await revokeInvite(db.prisma, trainer.id, id, NOW);

    expect(await complete(claim, { EMAIL: sent.get(who.email) })).toEqual({
      status: "invalid-link",
    });
  });

  it("accepts once when the right code is submitted twice at once", async () => {
    const who = addresses();
    const { trainer, sent, complete, claimId } = await setUp(who);
    const claim = await claimId([email(who.email)]);
    const codes = { EMAIL: sent.get(who.email) };

    const results = await Promise.all([complete(claim, codes), complete(claim, codes)]);

    expect(results.filter(({ status }) => status === "accepted")).toHaveLength(1);
    expect(await clientsOf(trainer.id, who.email)).toHaveLength(1);
  });

  describe("when the address already has an account", () => {
    /** A client of an earlier trainer, reachable on both channels. */
    async function existingClient() {
      const who = addresses();
      const earlier = await setUp(who);
      await earlier.accept([email(who.email), whatsApp(who.phone)]);
      return who;
    }

    it("reuses it, adding a second trainer relationship", async () => {
      const who = await existingClient();
      const { trainer, accept } = await setUp(who);

      expect(await accept([whatsApp(who.phone)])).toEqual({ status: "accepted" });

      const [client] = await clientsOf(trainer.id, who.phone);
      expect(client!.user.email).toBe(who.email);
      expect(await db.prisma.user.count({ where: { email: who.email } })).toBe(1);
    });

    it("will not add an address on the strength of one old number", async () => {
      const { phone } = await existingClient();
      const stranger = addresses().email;
      const { trainer, id, token, accept } = await setUp({ phone });

      expect(await accept([email(stranger), whatsApp(phone)])).toEqual({
        status: "account-conflict",
      });

      expect(await db.prisma.user.count({ where: { email: stranger } })).toBe(0);
      expect(await clientsOf(trainer.id, phone)).toHaveLength(0);
      // The invite is still usable with other details.
      expect(await findOpenInvite(db.prisma, token, NOW)).toMatchObject({ id });
    });

    it("will not merge two accounts", async () => {
      const first = await existingClient();
      const second = await existingClient();
      const { accept } = await setUp(first);

      expect(await accept([email(first.email), whatsApp(second.phone)])).toEqual({
        status: "account-conflict",
      });
    });

    it("will not turn a trainer account into a client", async () => {
      const { trainer } = await createPair(db.prisma);
      const user = await db.prisma.user.findFirstOrThrow({
        where: { trainerProfile: { id: trainer.id } },
      });
      const { accept } = await setUp({ email: user.email! });

      expect(await accept([email(user.email!)])).toEqual({ status: "account-conflict" });
    });

    it("leaves a STOP in place", async () => {
      const who = await existingClient();
      await db.prisma.channel.updateMany({
        where: { address: who.phone },
        data: { optedOutAt: NOW },
      });
      const { trainer, accept } = await setUp(who);
      await accept([whatsApp(who.phone)]);

      const [client] = await clientsOf(trainer.id, who.phone);
      const channel = await db.prisma.channel.findFirstOrThrow({ where: { address: who.phone } });
      expect(
        await sendBlockReason(db.prisma, { clientProfileId: client!.id, channelId: channel.id }),
      ).toBe("OPTED_OUT");
    });
  });
});

describe("an invite from a suspended trainer", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  it("stops working until the suspension is lifted", async () => {
    const { trainer } = await createPair(db.prisma);
    const { token } = (await createInvite(
      db.prisma,
      trainer.id,
      { name: "Asha", email: addresses().email, phone: null },
      NOW,
    ))!;
    const suspend = (suspendedAt: Date | null) =>
      db.prisma.user.update({ where: { id: trainer.userId }, data: { suspendedAt } });

    await suspend(NOW);
    expect(await findOpenInvite(db.prisma, token, NOW)).toBeNull();
    await suspend(null);
    expect(await findOpenInvite(db.prisma, token, NOW)).not.toBeNull();
  });
});
