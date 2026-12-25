import type { FileStore } from "@/lib/files/store";

/** A file store in memory, with the files open to inspection. */
export function createMemoryFileStore(): FileStore & {
  files: Map<string, Uint8Array<ArrayBuffer>>;
} {
  const files = new Map<string, Uint8Array<ArrayBuffer>>();
  return {
    files,
    async put(key, bytes) {
      files.set(key, new Uint8Array(bytes));
    },
    async get(key) {
      return files.get(key) ?? null;
    },
    async delete(keys) {
      for (const key of keys) files.delete(key);
    },
  };
}
