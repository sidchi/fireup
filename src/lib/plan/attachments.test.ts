import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createPair } from "@/test/factories";
import { createMemoryFileStore } from "@/test/file-store";

import { receiveAttachment, serveAttachment } from "./attachment-http";
import { addAttachment, deleteAttachment } from "./attachments";
import { PLAN_LIMITS } from "./limits";

let db: TestDatabase;
beforeAll(async () => {
  db = await createTestDatabase();
});
afterAll(() => db.dispose());

const PDF = new TextEncoder().encode("%PDF-1.7 synthetic");

async function setUp() {
  const { trainer, user, client } = await createPair(db.prisma);
  const session = await db.prisma.session.create({
    data: {
      title: "Day A",
      plan: { create: { title: "Base", clientProfileId: client.id } },
    },
  });
  const store = createMemoryFileStore();
  const trainerUser = { id: trainer.userId, role: "TRAINER" as const };
  const clientUser = { id: user.id, role: "CLIENT" as const };
  const add = (bytes: Uint8Array = PDF, name = "meal plan.pdf") =>
    addAttachment(db.prisma, store, trainer.id, session.id, { name, bytes });
  return { trainerId: trainer.id, sessionId: session.id, store, trainerUser, clientUser, add };
}

describe("addAttachment", () => {
  it("stores the bytes under a random key, typed by content and safely named", async () => {
    const { add, store } = await setUp();
    const result = await add(PDF, "../../Asha plan.exe");
    if (!result.ok) throw new Error(result.reason);

    const row = await db.prisma.attachment.findUniqueOrThrow({ where: { id: result.id } });
    expect(row).toMatchObject({
      fileName: "Asha plan.exe.pdf",
      contentType: "application/pdf",
      sizeBytes: PDF.length,
    });
    expect(row.storageKey).toMatch(/^attachments\/[0-9a-f-]{36}$/);
    expect(store.files.get(row.storageKey)).toEqual(PDF);
  });

  it.each([
    ["empty", new Uint8Array()],
    ["type", new TextEncoder().encode("<svg onload=alert(1)>")],
    ["too-large", new Uint8Array(PLAN_LIMITS.fileBytes + 1)],
  ])("refuses a file that is %s", async (reason, bytes) => {
    const { add, store } = await setUp();
    expect(await add(bytes)).toEqual({ ok: false, reason });
    expect(store.files.size).toBe(0);
  });

  it("limits files per session and bytes per trainer", async () => {
    const { add, sessionId } = await setUp();
    for (let i = 0; i < PLAN_LIMITS.filesPerSession; i++) await add();
    expect(await add()).toEqual({ ok: false, reason: "too-many" });

    await db.prisma.attachment.deleteMany({ where: { sessionId } });
    await db.prisma.attachment.create({
      data: {
        sessionId,
        storageKey: `seeded-${sessionId}`,
        fileName: "big.pdf",
        contentType: "application/pdf",
        sizeBytes: PLAN_LIMITS.trainerBytes - 1,
      },
    });
    expect(await add()).toEqual({ ok: false, reason: "quota" });
  });

  it("leaves no blob behind if the row cannot be written", async () => {
    const { add, store, sessionId } = await setUp();
    const put = store.put;
    // The session disappears between the checks and the insert.
    store.put = async (key, bytes, type) => {
      await put(key, bytes, type);
      await db.prisma.session.delete({ where: { id: sessionId } });
    };
    await expect(add()).rejects.toThrow();
    expect(store.files.size).toBe(0);
  });

  it("only lets the owning trainer attach or delete", async () => {
    const mine = await setUp();
    const theirs = await setUp();
    const file = { name: "a.pdf", bytes: PDF };
    expect(
      await addAttachment(db.prisma, mine.store, theirs.trainerId, mine.sessionId, file),
    ).toEqual({ ok: false, reason: "not-found" });

    const added = await mine.add();
    if (!added.ok) throw new Error(added.reason);
    expect(await deleteAttachment(db.prisma, mine.store, theirs.trainerId, added.id)).toBeNull();
    expect(mine.store.files.size).toBe(1);
    expect(await deleteAttachment(db.prisma, mine.store, mine.trainerId, added.id)).toBe(
      mine.sessionId,
    );
    expect(mine.store.files.size).toBe(0);
  });
});

describe("downloading", () => {
  it("serves the owner, and the client only once the session is scheduled", async () => {
    const mine = await setUp();
    const theirs = await setUp();
    const added = await mine.add();
    if (!added.ok) throw new Error(added.reason);
    const status = async (user: Parameters<typeof serveAttachment>[2]) =>
      (await serveAttachment(db.prisma, mine.store, user, added.id)).status;

    const response = await serveAttachment(db.prisma, mine.store, mine.trainerUser, added.id);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-disposition")).toContain("attachment;");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PDF);

    expect(await status(theirs.trainerUser)).toBe(404);
    expect(await status(theirs.clientUser)).toBe(404);
    expect(await status({ id: mine.trainerUser.id, role: "ADMIN" })).toBe(404);
    expect(await status(mine.clientUser)).toBe(404);

    const where = { sessionId: mine.sessionId };
    await db.prisma.occurrence.create({
      data: { sessionId: where.sessionId, slotDate: "2026-03-01", startsAt: new Date() },
    });
    expect(await status(mine.clientUser)).toBe(200);
    expect(await status(theirs.clientUser)).toBe(404);
    await db.prisma.occurrence.updateMany({ where, data: { status: "SKIPPED" } });
    expect(await status(mine.clientUser)).toBe(404);

    mine.store.files.clear();
    expect(await status(mine.trainerUser)).toBe(404);
  });
});

describe("the upload form post", () => {
  async function post(
    target: Awaited<ReturnType<typeof setUp>>,
    bytes: Uint8Array<ArrayBuffer> | null,
    headers: Record<string, string> = {},
    user = target.trainerUser,
  ) {
    const form = new FormData();
    if (bytes) form.set("file", new File([bytes], "plan.pdf"));
    // Serialise first: a FormData body has no Content-Length until it is encoded.
    const encoded = new Request("http://app.test/", { method: "POST", body: form });
    const body = await encoded.arrayBuffer();
    const request = new Request("http://app.test/", {
      method: "POST",
      body,
      headers: {
        "content-type": encoded.headers.get("content-type")!,
        "content-length": String(body.byteLength),
        ...headers,
      },
    });
    return receiveAttachment(db.prisma, target.store, user, target.sessionId, request);
  }

  it("redirects back to the session, with the reason if refused", async () => {
    const target = await setUp();
    const page = `/trainer/sessions/${target.sessionId}`;

    const saved = await post(target, PDF);
    expect([saved.status, saved.headers.get("location")]).toEqual([303, page]);
    expect(target.store.files.size).toBe(1);

    const location = async (response: Promise<Response>) =>
      (await response).headers.get("location");
    expect(await location(post(target, null))).toBe(`${page}?upload=empty`);
    expect(await location(post(target, new TextEncoder().encode("text")))).toBe(
      `${page}?upload=type`,
    );
    expect(await location(post(target, PDF, { "content-length": "99999999" }))).toBe(
      `${page}?upload=too-large`,
    );
  });

  it("answers 404 for someone else's session and reports a storage failure", async () => {
    const mine = await setUp();
    const theirs = await setUp();
    expect((await post(mine, PDF, {}, theirs.trainerUser)).status).toBe(404);

    mine.store.put = async () => {
      throw new Error("down");
    };
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await post(mine, PDF)).headers.get("location")).toContain("upload=failed");
    log.mockRestore();
  });
});
