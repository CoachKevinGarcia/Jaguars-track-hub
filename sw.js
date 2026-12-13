// Jaguars Track Hub : notifications, plus a saved copy of the app for weak signal
const SHELL = "jag-shell-1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("jag-shell-") && k !== SHELL) await caches.delete(k);
  await self.clients.claim();
})()));

// Our own files: try the network first, fall back to the saved copy after a few seconds.
// Pinned library and font files: use the saved copy, they never change.
const PINNED = ["cdn.jsdelivr.net", "cdnjs.cloudflare.com", "fonts.gstatic.com"];
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url), own = u.origin === self.location.origin;
  if (own && /version\.json$/.test(u.pathname)) return;
  if (!own && !PINNED.includes(u.hostname) && u.hostname !== "fonts.googleapis.com") return;
  if (PINNED.includes(u.hostname)) {
    e.respondWith(caches.open(SHELL).then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok || r.type === "opaque") c.put(req, r.clone());
      return r;
    }));
    return;
  }
  const key = req.mode === "navigate" ? new Request(new URL("./", self.registration.scope).href) : req;
  e.respondWith((async () => {
    const c = await caches.open(SHELL);
    const net = fetch(req).then((r) => { if (r.ok) c.put(key, r.clone()); return r; });
    if (req.cache === "reload" || req.cache === "no-store") return net;
    const saved = await c.match(key, { ignoreSearch: req.mode === "navigate" });
    if (!saved) return net;
    const late = new Promise((ok) => setTimeout(() => ok(saved), 3500));
    return Promise.race([net.catch(() => saved), late]);
  })());
});

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "Jaguars", {
    body: d.body || "",
    tag: d.tag || undefined,
    renotify: !!d.tag,
    icon: "app/icon-192.png",
    badge: "app/icon-192.png",
    data: { url: d.url || self.registration.scope },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || self.registration.scope;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) {
      if (w.url.startsWith(self.registration.scope)) {
        await w.focus();
        w.postMessage({ jagOpen: url });
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
