import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

export const ORIGIN = "https://fireup.test";

type Listener = (event: unknown) => void;

/** Just enough of CacheStorage: keys are absolute URLs, one Map per named cache. */
export class FakeCacheStorage {
  readonly stores = new Map<string, Map<string, Response>>();

  constructor(private readonly network: (url: string) => Promise<Response>) {}

  async open(name: string) {
    const store = this.stores.get(name) ?? new Map<string, Response>();
    this.stores.set(name, store);
    const key = (request: string | { url: string }) =>
      new URL(typeof request === "string" ? request : request.url, ORIGIN).href;
    return {
      match: async (request: string | { url: string }) => store.get(key(request))?.clone(),
      put: async (request: { url: string }, response: Response) => {
        store.set(key(request), response);
      },
      addAll: async (urls: string[]) => {
        for (const url of urls) {
          const response = await this.network(key(url));
          if (!response.ok) throw new TypeError(`addAll failed for ${url}`);
          store.set(key(url), response);
        }
      },
    };
  }

  async match(url: string, { cacheName }: { cacheName: string }) {
    return (await this.open(cacheName)).match(url);
  }

  async keys() {
    return [...this.stores.keys()];
  }

  async delete(name: string) {
    return this.stores.delete(name);
  }
}

/** Runs public/sw.js, unmodified, against a fake worker global scope and network. */
export function loadServiceWorker({
  version = "test",
  network,
  windows = [],
}: {
  version?: string;
  network: (url: string) => Promise<Response>;
  /** Pages of this site that are already open. */
  windows?: { url: string; focus: () => Promise<void> }[];
}) {
  const shown: { title: string; options: NotificationOptions }[] = [];
  const opened: string[] = [];
  const listeners = new Map<string, Listener>();
  const caches = new FakeCacheStorage(network);
  const scope = {
    location: new URL(`${ORIGIN}/sw.js?v=${version}`),
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    skipWaiting: async () => {},
    clients: {
      claim: async () => {},
      matchAll: async () => windows,
      openWindow: async (url: string) => void opened.push(url),
    },
    registration: {
      showNotification: async (title: string, options: NotificationOptions) => {
        shown.push({ title, options });
      },
    },
  };

  runInNewContext(readFileSync("public/sw.js", "utf8"), {
    self: scope,
    caches,
    fetch: (request: { url: string }) => network(request.url),
    URL,
  });

  /** Dispatches a lifecycle event and waits for the work passed to `waitUntil`. */
  async function lifecycle(type: "install" | "activate") {
    let work: Promise<unknown> = Promise.resolve();
    listeners.get(type)?.({ waitUntil: (promise: Promise<unknown>) => (work = promise) });
    await work;
  }

  /** Dispatches a fetch. Returns undefined when the worker leaves the request to the browser. */
  function request(path: string, { method = "GET", mode = "cors" } = {}) {
    let response: Promise<Response> | undefined;
    listeners.get("fetch")?.({
      request: { url: new URL(path, ORIGIN).href, method, mode },
      respondWith: (promise: Promise<Response>) => (response = promise),
    });
    return response;
  }

  async function dispatch(type: string, event: object) {
    let work: Promise<unknown> = Promise.resolve();
    listeners.get(type)?.({ ...event, waitUntil: (promise: Promise<unknown>) => (work = promise) });
    await work;
  }

  /** A push arriving with this text as its (already decrypted) payload. */
  const push = (payload?: string) =>
    dispatch("push", {
      data: payload === undefined ? null : { json: () => JSON.parse(payload) as unknown },
    });

  /** A tap on a notification. Resolves to whether it was closed. */
  async function click(data: unknown) {
    let closed = false;
    await dispatch("notificationclick", {
      notification: { data, close: () => (closed = true) },
    });
    return closed;
  }

  return { caches, lifecycle, request, push, click, shown, opened };
}
