/**
 * Where uploaded bytes live. Keys are random and carry no name or personal data, and nothing
 * here is reachable by URL: the app reads a file and serves it after checking who is asking.
 */
export interface FileStore {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** Null if there is no such file. */
  get(key: string): Promise<ReadableStream<Uint8Array> | Uint8Array<ArrayBuffer> | null>;
  delete(keys: string[]): Promise<void>;
}
