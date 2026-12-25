/** Vercel Blob, in a private store: every read needs the store's credentials. */
import { del, get, put } from "@vercel/blob";

import type { FileStore } from "./store";

type BlobSdk = { put: typeof put; get: typeof get; del: typeof del };

export function createBlobFileStore(sdk: BlobSdk = { put, get, del }): FileStore {
  return {
    async put(key, bytes, contentType) {
      // Keys are already random; a suffix would only make the stored key differ from ours.
      await sdk.put(key, Buffer.from(bytes), {
        access: "private",
        contentType,
        addRandomSuffix: false,
      });
    },
    async get(key) {
      const result = await sdk.get(key, { access: "private" });
      return result?.statusCode === 200 ? result.stream : null;
    },
    async delete(keys) {
      if (keys.length > 0) await sdk.del(keys);
    },
  };
}
