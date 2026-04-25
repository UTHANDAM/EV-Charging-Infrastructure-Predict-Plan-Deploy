const CACHE_NAME = "eviq-shell-v2";
const APP_SHELL = [
  "./",
  "./index.html",
  "./signals.html",
  "./explorer.html",
  "./planner.html",
  "./assistant.html",
  "./report.html",
  "./css/styles.css",
  "./js/app.js",
  "./data/data-catalog.js",
  "./data/official-signals.js",
  "./data/charging-supply.js",
  "./data/ev-demand.js",
  "./data/service-centers.js",
  "./data/planner-models.js",
  "./data/official-snapshot.js",
  "./assets/icon.svg",
  "./manifest.webmanifest"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).catch(() => caches.match("./index.html"));
    })
  );
});
