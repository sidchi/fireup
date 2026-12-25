import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createBlobFileStore } from "./blob";
import { createFileStore } from "./create";
import { contentDisposition, MAX_FILE_NAME_LENGTH, safeFileName, sniffFileType } from "./inspect";
import { createLocalFileStore } from "./local";

const bytes = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0));

describe("sniffFileType", () => {
  it.each([
    ["%PDF-1.7", "application/pdf"],
    ["\xff\xd8\xff\xe0", "image/jpeg"],
    ["\x89PNG\r\n\x1a\n", "image/png"],
    ["RIFF\0\0\0\0WEBP", "image/webp"],
    ["RIFF\0\0\0\0WAVE", null],
    ["GIF89a", null],
    ["<svg/>", null],
    ["<html>%PDF-", null],
    ["", null],
  ])("reads %j as %s", (content, type) => {
    expect(sniffFileType(bytes(content))).toBe(type);
  });
});

describe("safeFileName", () => {
  it.each([
    ["Plan.PDF", "Plan.pdf"],
    ["C:\\Users\\a\\plan.pdf", "plan.pdf"],
    ["../../.env", "env.pdf"],
    ["a\r\nb\u202egnp.pdf", "abgnp.pdf"],
    ["invoice.html", "invoice.html.pdf"],
    ["आहार.pdf", "आहार.pdf"],
    ["   ", "file.pdf"],
  ])("turns %j into %j", (name, expected) => {
    expect(safeFileName(name, "application/pdf")).toBe(expected);
  });

  it("keeps the extension when shortening", () => {
    const name = safeFileName(`${"😀".repeat(200)}.jpeg`, "image/jpeg");
    expect([...name]).toHaveLength(MAX_FILE_NAME_LENGTH);
    expect(name.endsWith("😀.jpeg")).toBe(true);
  });
});

describe("contentDisposition", () => {
  it("shows images inline and keeps any name inside the header", () => {
    expect(contentDisposition("आ (1).png", "image/png")).toBe(
      `inline; filename="_ (1).png"; filename*=UTF-8''%E0%A4%86%20%281%29.png`,
    );
    expect(contentDisposition("a.pdf", "application/pdf")).toMatch(/^attachment;/);
  });
});

describe("local file store", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "fireup-files-"));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it("writes, reads and deletes, and stays inside its directory", async () => {
    const store = createLocalFileStore(dir);
    await store.put("attachments/a", bytes("hello"), "application/pdf");
    expect(await store.get("attachments/a")).toEqual(bytes("hello"));
    await store.delete(["attachments/a", "attachments/never-there"]);
    expect(await store.get("attachments/a")).toBeNull();
    await expect(store.get("../outside")).rejects.toThrow("Invalid storage key");
  });
});

describe("Blob file store", () => {
  it("keeps files private and reports a missing one as null", async () => {
    const sdk = {
      put: vi.fn(),
      get: vi.fn().mockResolvedValue(null),
      del: vi.fn(),
    };
    const store = createBlobFileStore(sdk);
    await store.put("attachments/a", bytes("x"), "image/png");
    expect(sdk.put).toHaveBeenCalledWith("attachments/a", Buffer.from("x"), {
      access: "private",
      contentType: "image/png",
      addRandomSuffix: false,
    });
    expect(await store.get("attachments/a")).toBeNull();
    expect(sdk.get).toHaveBeenCalledWith("attachments/a", { access: "private" });

    const stream = new ReadableStream();
    sdk.get.mockResolvedValue({ statusCode: 200, stream });
    expect(await store.get("attachments/a")).toBe(stream);

    await store.delete([]);
    expect(sdk.del).not.toHaveBeenCalled();
    await store.delete(["attachments/a"]);
    expect(sdk.del).toHaveBeenCalledWith(["attachments/a"]);
  });
});

describe("createFileStore", () => {
  it.each([{ VERCEL: "1" }, { NODE_ENV: "production" }, { VERCEL: "1", FILE_STORE_DIR: "x" }])(
    "refuses to use the local disk for %o",
    async (env) => {
      await expect(createFileStore(env).put("k", bytes("x"), "image/png")).rejects.toThrow(
        "not configured",
      );
    },
  );
});
