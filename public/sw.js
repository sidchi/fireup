/*
 * fireup service worker: an offline shell, nothing more.
 *
 * This app will hold health data, so the rule is an allowlist. Only two things are ever cached:
 * the static offline page and content-hashed build assets and icons. Page HTML, API responses
 * and React Server Component payloads always go to the network and are never stored.
 */

const CACHE_PREFIX = "fireup-shell-";
const CACHE = CACHE_PREFIX + (new URL(self.location.href).searchParams.get("v") || "dev");
const OFFLINE_URL = "/offline";
const STATIC_PREFIXES = ["/_next/static/", "/icons/"];
const PRECACHE = [OFFLINE_URL, "/icons/icon-192.png"];

async function precache() {
  const cache = await caches.open(CACHE);
  await cache.addAll(PRECACHE);

  // The offline page needs its stylesheet and scripts, whose names change on every build.
  const offline = await cache.match(OFFLINE_URL);
  const html = await offline.text();
  const assets = new Set(html.match(/\/_next\/static\/[^"'\\\s)]+/g) ?? []);
  await cache.addAll([...assets]);
}

async function networkWithOfflineFallback(request) {
  try {
    return await fetch(request);
  } catch (error) {
    const fallback = await caches.match(OFFLINE_URL, { cacheName: CACHE });
    if (fallback) return fallback;
    throw error;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

async function deleteOldCaches() {
  const names = await caches.keys();
  await Promise.all(
    names
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE)
      .map((name) => caches.delete(name)),
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(deleteOldCaches().then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(networkWithOfflineFallback(request));
  } else if (STATIC_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
    event.respondWith(cacheFirst(request));
  }
});
