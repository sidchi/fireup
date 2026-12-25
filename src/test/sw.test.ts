import { describe, expect, it, vi } from "vitest";

import { loadServiceWorker } from "./service-worker-harness";

const OFFLINE_HTML = `<link rel="stylesheet" href="/_next/static/css/app.css"/>
<script src="/_next/static/chunks/main.js" async></script><h1>offline</h1>`;

function online() {
  return vi.fn(async (url: string) => {
    const { pathname } = new URL(url);
    return new Response(pathname === "/offline" ? OFFLINE_HTML : `network ${pathname}`);
  });
}

const cachedPaths = (worker: ReturnType<typeof loadServiceWorker>, name: string) =>
  [...(worker.caches.stores.get(name)?.keys() ?? [])].map((url) => new URL(url).pathname).sort();

describe("service worker", () => {
  it("precaches the offline page together with the assets it references", async () => {
    const worker = loadServiceWorker({ version: "abc", network: online() });
    await worker.lifecycle("install");

    expect(cachedPaths(worker, "fireup-shell-abc")).toEqual([
      "/_next/static/chunks/main.js",
      "/_next/static/css/app.css",
      "/icons/icon-192.png",
      "/offline",
    ]);
  });

  it("deletes caches from earlier deployments and leaves others alone", async () => {
    const worker = loadServiceWorker({ version: "new", network: online() });
    await worker.caches.open("fireup-shell-old");
    await worker.caches.open("someone-elses-cache");
    await worker.lifecycle("install");
    await worker.lifecycle("activate");

    expect(await worker.caches.keys()).toEqual(["someone-elses-cache", "fireup-shell-new"]);
  });

  it("answers a navigation with the offline page when the network is down", async () => {
    const network = online();
    const worker = loadServiceWorker({ network });
    await worker.lifecycle("install");
    network.mockRejectedValue(new TypeError("offline"));

    const response = await worker.request("/clients/123", { mode: "navigate" });

    expect(await response?.text()).toContain("offline");
  });

  it("never stores page HTML, even after a successful navigation", async () => {
    const worker = loadServiceWorker({ network: online() });
    await worker.lifecycle("install");
    const before = cachedPaths(worker, "fireup-shell-test");

    const response = await worker.request("/clients/123", { mode: "navigate" });

    expect(await response?.text()).toBe("network /clients/123");
    expect(cachedPaths(worker, "fireup-shell-test")).toEqual(before);
  });

  it("serves a hashed asset from cache after the first request", async () => {
    const network = online();
    const worker = loadServiceWorker({ network });

    await worker.request("/_next/static/chunks/page.js");
    const second = await worker.request("/_next/static/chunks/page.js");

    expect(await second?.text()).toBe("network /_next/static/chunks/page.js");
    expect(network).toHaveBeenCalledTimes(1);
  });

  it("does not cache a failed asset response", async () => {
    const worker = loadServiceWorker({
      network: async () => new Response("missing", { status: 404 }),
    });

    await worker.request("/_next/static/chunks/gone.js");

    expect(cachedPaths(worker, "fireup-shell-test")).toEqual([]);
  });

  it.each([
    ["an API call", "/api/clients", {}],
    ["a server component payload", "/clients?_rsc=1", {}],
    ["a form post", "/", { method: "POST", mode: "navigate" }],
    ["another origin", "https://elsewhere.test/_next/static/x.js", {}],
  ])("leaves %s to the browser", (_label, path, init) => {
    const worker = loadServiceWorker({ network: online() });

    expect(worker.request(path, init)).toBeUndefined();
  });
});
