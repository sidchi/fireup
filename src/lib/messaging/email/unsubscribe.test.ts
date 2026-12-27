import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { sendBlockReason } from "@/lib/consent";
import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createConsentedPair } from "@/test/factories";

import {
  readUnsubscribeToken,
  receiveUnsubscribe,
  unsubscribeLinks,
  unsubscribeToken,
} from "./unsubscribe";

const SECRET = "test-secret";

describe("unsubscribe tokens", () => {
  it("round-trips the channel id", () => {
    expect(readUnsubscribeToken(SECRET, unsubscribeToken(SECRET, "chan1"))).toBe("chan1");
  });

  it.each([
    ["another secret", unsubscribeToken("other", "chan1")],
    ["another channel's signature", `chan2.${unsubscribeToken(SECRET, "chan1").split(".")[1]}`],
    ["no signature", "chan1"],
    ["a truncated signature", unsubscribeToken(SECRET, "chan1").slice(0, -1)],
    ["extra parts", `${unsubscribeToken(SECRET, "chan1")}.x`],
  ])("rejects %s", (_, token) => {
    expect(readUnsubscribeToken(SECRET, token)).toBeNull();
  });

  it("links to the page for people and the endpoint for mail clients", () => {
    const links = unsubscribeLinks({ origin: "https://app.example.com", secret: SECRET }, "c1");
    const token = unsubscribeToken(SECRET, "c1");

    expect(links).toEqual({
      page: `https://app.example.com/unsubscribe/${token}`,
      oneClick: `https://app.example.com/api/unsubscribe/${token}`,
    });
  });
});

describe("unsubscribing", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  const post = (token: string, body: string) =>
    receiveUnsubscribe(
      db.prisma,
      SECRET,
      token,
      new Request("https://app.example.com", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      }),
    );

  it("opts the channel out for every trainer and records each withdrawal once", async () => {
    const pair = await createConsentedPair(db.prisma);
    const token = unsubscribeToken(SECRET, pair.channel.id);

    const first = await post(token, "List-Unsubscribe=One-Click");
    const again = await post(token, "List-Unsubscribe=One-Click");

    expect([first.status, again.status]).toEqual([200, 200]);
    const target = { clientProfileId: pair.client.id, channelId: pair.channel.id };
    expect(await sendBlockReason(db.prisma, target)).toBe("OPTED_OUT");
    expect(
      await db.prisma.consentEvent.findMany({
        where: { channelId: pair.channel.id, action: "REVOKED" },
        select: { clientProfileId: true, source: true },
      }),
    ).toEqual([{ clientProfileId: pair.client.id, source: "UNSUBSCRIBE_LINK" }]);
  });

  it("sends the page's form back to the page", async () => {
    const token = unsubscribeToken(SECRET, "gone");

    const response = await post(token, "from=page");

    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe(`/unsubscribe/${token}?done=1`);
  });

  it("changes nothing for a forged token", async () => {
    const pair = await createConsentedPair(db.prisma);

    const response = await post(`${pair.channel.id}.forged`, "");

    expect(response.status).toBe(404);
    const channel = await db.prisma.channel.findUniqueOrThrow({ where: { id: pair.channel.id } });
    expect(channel.optedOutAt).toBeNull();
  });
});
