/**
 * sw.js - service worker (makes the site installable and usable with a weak connection).
 *
 * Strategy
 *  - Static files (html/js/css/images): NETWORK FIRST, cache as fallback, so a
 *    new deploy is picked up immediately and the app still opens offline.
 *  - GET /api/menu: network first, cached copy as fallback (so the menu shows offline).
 *  - Everything else under /api/ (orders, tracking, ADMIN) and /admin: never
 *    touched or cached - always goes straight to the network.
 */
const CACHE = "rahma-v3";
const SHELL = [
  "/", "/index.html", "/style.css", "/app.js", "/dom.js", "/img/logo.svg", "/img/placeholder.svg",
  "/img/kofta.svg", "/img/kebab.svg", "/img/tarb.svg", "/img/shabaka.svg", "/img/shish.svg", "/img/chicken.svg",
  "/img/hawawshi.svg", "/img/raw-kofta.svg", "/img/bread.svg", "/img/salad.svg", "/img/tahini.svg",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // fonts etc. go to the network normally
  if (url.pathname.startsWith("/admin") || url.pathname.endsWith("/admin.js") || url.pathname.endsWith("/admin.css")) return;
  if (url.pathname.startsWith("/api/") && url.pathname !== "/api/menu") return;

  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || (req.mode === "navigate" ? caches.match("/index.html") : Response.error())))
  );
});
