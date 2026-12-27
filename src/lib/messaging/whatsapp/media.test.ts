import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createTestDatabase, type TestDatabase } from "@/test/db";
import { createWhatsAppPair } from "@/test/factories";
import { createMemoryFileStore } from "@/test/file-store";

import { ProviderError } from "../provider";
import { createCloudMediaSource } from "./cloud";
import { fetchReplyMedia, type MediaSource } from "./media";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
const MP4 = new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode("ftypisom")]);
const HEIC = new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode("ftypheic")]);
const OGG = new TextEncoder().encode("OggS-voice-note");

describe("fetchReplyMedia", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.dispose());

  let sequence = 0;
  async function waiting(mediaContentType: string, mediaFileName: string | null = null) {
    const { client, user, channel } = await createWhatsAppPair(db.prisma);
    const n = ++sequence;
    const { id } = await db.prisma.reply.create({
      data: {
        clientProfileId: client.id,
        channelId: channel.id,
        userId: user.id,
        providerMessageId: `wamid.media.${n}`,
        providerMediaId: `media-${n}`,
        mediaContentType,
        mediaFileName,
      },
    });
    return {
      id,
      reply: () => db.prisma.reply.findUniqueOrThrow({ where: { id } }),
    };
  }

  const gives = (bytes: Uint8Array): MediaSource => ({
    download: async () => new Uint8Array(bytes),
  });
  const fails = (error: unknown): MediaSource => ({
    download: async () => {
      throw error;
    },
  });

  it.each([
    ["a photo", JPEG, "image/jpeg", "image/jpeg", "image.jpg"],
    ["a voice note", OGG, "audio/ogg; codecs=opus", "audio/ogg", "audio.ogg"],
    ["a video", MP4, "video/mp4", "video/mp4", "video.mp4"],
    ["an audio MP4", MP4, "audio/mp4", "audio/mp4", "audio.m4a"],
  ])("stores %s under a random key", async (_, bytes, declared, contentType, fileName) => {
    const t = await waiting(declared);
    const store = createMemoryFileStore();

    const summary = await fetchReplyMedia(db.prisma, store, gives(bytes), [t.id]);

    expect(summary).toEqual({ stored: 1, rejected: 0, pending: 0 });
    const reply = await t.reply();
    expect(reply).toMatchObject({
      mediaContentType: contentType,
      mediaFileName: fileName,
      mediaSizeBytes: bytes.length,
      providerMediaId: null,
    });
    expect(reply.mediaKey).toMatch(/^replies\//);
    expect(store.files.get(reply.mediaKey!)).toEqual(new Uint8Array(bytes));
  });

  it.each([
    ["markup", new TextEncoder().encode("<html>")],
    ["a HEIC photo posing as video", HEIC],
  ])("refuses %s, whatever it was declared as", async (_, bytes) => {
    const t = await waiting("video/mp4");
    const store = createMemoryFileStore();

    await fetchReplyMedia(db.prisma, store, gives(bytes), [t.id]);

    expect(await t.reply()).toMatchObject({
      mediaKey: null,
      providerMediaId: null,
      mediaError: "type",
    });
    expect(store.files.size).toBe(0);
  });

  it("gives up when retrying cannot help", async () => {
    const t = await waiting("image/jpeg");
    const source = fails(new ProviderError("permanent", "too-large"));

    await fetchReplyMedia(db.prisma, createMemoryFileStore(), source, [t.id]);

    expect(await t.reply()).toMatchObject({ providerMediaId: null, mediaError: "too-large" });
  });

  it("leaves the file waiting after a passing failure, and a later run stores it", async () => {
    const t = await waiting("image/jpeg");
    const store = createMemoryFileStore();

    await fetchReplyMedia(db.prisma, store, fails(new Error("boom")), [t.id]);
    expect(await t.reply()).toMatchObject({ mediaError: "unexpected-error" });
    await fetchReplyMedia(db.prisma, store, gives(JPEG), [t.id]);

    expect(await t.reply()).toMatchObject({ mediaError: null, mediaSizeBytes: JPEG.length });
  });

  it("waits out a storage failure", async () => {
    const t = await waiting("image/jpeg");
    const store = createMemoryFileStore();
    store.put = async () => {
      throw new Error("down");
    };

    const summary = await fetchReplyMedia(db.prisma, store, gives(JPEG), [t.id]);

    expect(summary.pending).toBe(1);
    expect(await t.reply()).toMatchObject({ mediaError: "storage", mediaKey: null });
  });
});

describe("createCloudMediaSource", () => {
  const url = "https://lookaside.fbsbx.com/whatsapp/file";
  const source = (...responses: Response[]) => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    for (const response of responses) fetch.mockResolvedValueOnce(response);
    return {
      fetch,
      source: createCloudMediaSource({ accessToken: "token", phoneNumberId: "1000", fetch }),
    };
  };

  it("resolves the id, then downloads with the token", async () => {
    const t = source(Response.json({ url }), new Response(JPEG));

    expect(await t.source.download("m/1", 100)).toEqual(JPEG);
    expect(t.fetch.mock.calls.map(([target]) => target)).toEqual([
      "https://graph.facebook.com/v27.0/m%2F1?phone_number_id=1000",
      url,
    ]);
    expect(t.fetch.mock.calls[1]![1]?.headers).toEqual({ Authorization: "Bearer token" });
  });

  it.each(["https://evil.example/file", "http://lookaside.fbsbx.com/file", "nonsense"])(
    "never sends the token to %s",
    async (bad) => {
      const t = source(Response.json({ url: bad }));

      await expect(t.source.download("1", 100)).rejects.toMatchObject({ code: "no-media-url" });
      expect(t.fetch).toHaveBeenCalledTimes(1);
    },
  );

  it("stops reading at the limit", async () => {
    const t = source(Response.json({ url }), new Response(new Uint8Array(101)));

    await expect(t.source.download("1", 100)).rejects.toMatchObject({
      kind: "permanent",
      code: "too-large",
    });
  });
});
