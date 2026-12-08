/* Kiosk service worker: everything network-first, cached copies for offline use. */
const VERSION = "kiosk-v3";
const SHELL = [
  "./", "index.html", "css/app.css", "js/app.js", "manifest.webmanifest",
  "fonts/fonts.css", "fonts/inter-normal-latin.woff2", "fonts/inter-normal-latin-ext.woff2",
  "fonts/newsreader-normal-latin.woff2", "fonts/newsreader-normal-latin-ext.woff2",
  "fonts/newsreader-italic-latin.woff2", "fonts/newsreader-italic-latin-ext.woff2",
  "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "icons/apple-touch-icon.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // News data: always try the network, fall back to the last copy.
  if (url.origin === location.origin && url.pathname.endsWith("/data/news.json")) {
    e.respondWith(
      fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put("data/news.json", copy)); }
        return res;
      }).catch(() => caches.match("data/news.json"))
    );
    return;
  }

  // App files: newest from the network (so updates show up at once), cached copy when offline.
  if (url.origin === location.origin) {
    e.respondWith(
      fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match("index.html")))
    );
  }
  // Article images from publishers: let the browser's own cache handle them.
});
