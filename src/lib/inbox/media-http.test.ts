import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createWhatsAppPair } from "@/test/factories";
import { createMemoryFileStore } from "@/test/file-store";

import { serveReplyMedia } from "./media-http";

describe("serveReplyMedia", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  it("gives a file to its trainer only, locked down", async () => {
    const t = await createWhatsAppPair(db.prisma);
    const other = await createWhatsAppPair(db.prisma);
    const store = createMemoryFileStore();
    await store.put("replies/k", new TextEncoder().encode("%PDF-1.7"), "application/pdf");
    const reply = await db.prisma.reply.create({
      data: {
        clientProfileId: t.client.id,
        channelId: t.channel.id,
        userId: t.user.id,
        providerMessageId: "wamid.media.1",
        mediaKey: "replies/k",
        mediaContentType: "application/pdf",
        mediaFileName: "report.pdf",
      },
    });
    const get = (userId: string) => serveReplyMedia(db.prisma, store, userId, reply.id);

    const ok = await get(t.trainer.userId);
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("%PDF-1.7");
    expect(ok.headers.get("content-disposition")).toContain("attachment");
    expect(ok.headers.get("content-security-policy")).toContain("sandbox");
    expect(ok.headers.get("cache-control")).toBe("private, no-store");

    expect((await get(other.trainer.userId)).status).toBe(404);
    // The client who sent it has no route to it here either.
    expect((await get(t.user.id)).status).toBe(404);

    await store.delete(["replies/k"]);
    expect((await get(t.trainer.userId)).status).toBe(404);
  });
});
