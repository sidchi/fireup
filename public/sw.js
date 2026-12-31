/*
 * fireup service worker: an offline shell and push notifications, nothing more.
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

/** The server encrypts `{ title, body, url, tag }` for this device. */
function readPush(data) {
  let message = {};
  try {
    message = data?.json() ?? {};
  } catch {
    // Still show something: browsers revoke push from a worker that receives and shows nothing.
  }
  const text = (value, otherwise) => (typeof value === "string" && value ? value : otherwise);
  return {
    title: text(message.title, "fireup"),
    body: text(message.body, "Open fireup to see what is new."),
    url: text(message.url, "/"),
    tag: text(message.tag, "fireup"),
  };
}

/** Opens only this site, whatever the payload says. Reuses an open window if there is one. */
async function openPage(path) {
  const target = new URL(path, self.location.origin);
  const url = target.origin === self.location.origin ? target.href : self.location.origin + "/";
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const open = windows.find((client) => client.url === url);
  if (open) return open.focus();
  return self.clients.openWindow(url);
}

self.addEventListener("push", (event) => {
  const { title, body, url, tag } = readPush(event.data);
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag,
      // A replacement should still be noticed.
      renotify: true,
      icon: "/icons/icon-192.png",
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openPage(event.notification.data?.url ?? "/"));
});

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
