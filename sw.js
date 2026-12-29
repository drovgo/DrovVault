/* DrovVault service worker — offline app shell only.
   App shell only; vault data syncs encrypted. */
const CACHE = "drovvault-v65-fullscreen-taskbar";
const ASSETS = ["./", "./index.html", "./manifest.webmanifest", "./icon.svg", "./icon-192.svg?v=1", "./sync.js"];
self.addEventListener("install", (e) => {
  // Cache each asset separately so one missing file (e.g. a PNG icon
  // not yet uploaded) never blocks the whole offline shell.
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.allSettled(ASSETS.map((a) => c.add(a))))
      .then(() => self.skipWaiting())
  );
});
self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "SKIP_WAITING") self.skipWaiting();
});
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    const old = keys.filter((k) => k !== CACHE);
    await Promise.all(old.map((k) => caches.delete(k)));
    await self.clients.claim();
    /* Force update (29 Dec 2026): if this activation replaced an older
       cached copy, refresh open pages once so old UI (old colour
       options) never stays on the phone. First install has no old
       cache, so it never reloads a page being typed in. */
    if (old.length) {
      const wins = await self.clients.matchAll({ type: "window" });
      await Promise.all(wins.map((c) => {
        try { return c.navigate(c.url); } catch (err) { return null; }
      }));
    }
  })());
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return; // never cache Supabase/API responses
  const isPage = e.request.mode === "navigate" || url.pathname.endsWith("/") || url.pathname.endsWith("/index.html");
  if (isPage) {
    // Network-first for the app page so updates show immediately; cache = offline fallback.
    e.respondWith(
      fetch(e.request).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put("./index.html", copy));
        }
        return res;
      }).catch(() => caches.match("./index.html"))
    );
    return;
  }
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => {
      const net = fetch(e.request).then((res) => {
        if (res.ok && new URL(e.request.url).origin === location.origin) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      }).catch(() => hit || caches.match("./index.html"));
      return hit || net;
    })
  );
});
