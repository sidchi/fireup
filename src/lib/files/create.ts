import { createBlobFileStore } from "./blob";
import { createLocalFileStore } from "./local";
import type { FileStore } from "./store";

export const DEFAULT_FILE_STORE_DIR = ".uploads";

/**
 * Picks the storage from the environment. A deployment without Blob fails loudly instead of
 * writing health files to a disk that disappears with the function.
 */
export function createFileStore(env: Record<string, string | undefined>): FileStore {
  // The Blob SDK reads its own credentials; these only say that a store is attached.
  if (env.BLOB_READ_WRITE_TOKEN || env.BLOB_STORE_ID) return createBlobFileStore();
  // An explicit directory also covers `next start` in end-to-end tests, but never a deployment.
  if (!env.VERCEL && (env.FILE_STORE_DIR || env.NODE_ENV !== "production")) {
    return createLocalFileStore(env.FILE_STORE_DIR || DEFAULT_FILE_STORE_DIR);
  }
  const unconfigured = async (): Promise<never> => {
    throw new Error("File storage is not configured: connect a private Vercel Blob store.");
  };
  return { put: unconfigured, get: unconfigured, delete: unconfigured };
}
