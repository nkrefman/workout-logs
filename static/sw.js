"use strict";
// Phone-only version: keeps a copy of the app on the device so it opens without a signal. The log isn't in here (see local.js).
// VERSION is filled in when the site is published; a new version is downloaded whole, then used from the next start.
const VERSION = "__VERSION__";
const CACHE = `workout-logs-app-${VERSION}`;
const FILES = ["./", "index.html", "style.css", "mode.js", "local-core.js", "local.js", "app.js", "starter.json", "manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png"];
self.addEventListener("install", ev => ev.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" }))))));
self.addEventListener("activate", ev => ev.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("workout-logs-app-") && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener("message", ev => { if (ev.data === "use-new-version") self.skipWaiting(); });
self.addEventListener("fetch", ev => {
  if (ev.request.method !== "GET" || new URL(ev.request.url).origin !== location.origin) return;
  ev.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(ev.request.mode === "navigate" ? "index.html" : ev.request, { ignoreSearch: true });
    return hit || fetch(ev.request);
  })());
});
