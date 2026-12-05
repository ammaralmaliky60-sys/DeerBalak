"use strict";

const CACHE = "deerbalak-v2";
const FILES = [
  "./", "index.html", "styles.css", "app.js", "manifest.webmanifest",
  "assets/brand-mark.png", "assets/app-icon.png", "assets/shopping-basket.webp",
  "assets/cairo-arabic.woff2", "assets/cairo-latin.woff2", "assets/material-symbols.woff2"
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)));
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(key => key.startsWith("deerbalak-") && key !== CACHE).map(key => caches.delete(key))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  const allowed = FILES.some(file => new URL(file, self.registration.scope).pathname === url.pathname);
  if (!allowed) return;
  event.respondWith(caches.open(CACHE).then(async cache => {
    const cached = await cache.match(event.request, { ignoreSearch: true });
    return cached || fetch(event.request);
  }));
});
