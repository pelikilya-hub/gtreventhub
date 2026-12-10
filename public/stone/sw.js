// Сервис-воркер Stone Shop (scope /stone/): меню работает без сети.
// Корневой /sw.js основного приложения (пуши GTR) не трогаем: у нас своя область /stone/
// и свои кэши с префиксом stone-sw-; кэш миниатюр stone-render-* ведёт страница (thumbs.js).
//  • страница (index.html) — сеть первой, при обрыве — из кэша;
//  • картинки, иконки, шрифты — кэш первым (меняются редко, имена файлов стабильны);
//  • js/css/manifest — тоже из кэша мгновенно, но в фоне сверяемся с сетью: правка
//    без смены версии воркера доедет при следующем открытии;
//  • /api/* — только сеть (очередь заказов — в order.js).
const V = "stone-sw-v1";
const PAGES = V + "-pages", STATIC = V + "-static", MEDIA = V + "-media";
const CORE = [
  "/stone/", "/stone/stone.css", "/stone/core.js", "/stone/app.js", "/stone/data.js", "/stone/bud.js", "/stone/roll.js", "/stone/art.js",
  "/stone/thumbs.js", "/stone/shell.js", "/stone/shell.css", "/stone/manifest.webmanifest", "/stone/icon.svg", "/stone/icons/icon-192.png",
];

const put = (name, req, res) => caches.open(name).then((c) => c.put(req, res)).catch(() => {});
const bucket = (u) => (u.pathname === "/stone/" || u.pathname === "/stone/index.html" ? PAGES : /\.(png|webp|jpe?g|gif|svg|ico|woff2?)$/.test(u.pathname) ? MEDIA : STATIC);

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    await Promise.allSettled(CORE.map(async (p) => { const r = await fetch(p, { cache: "no-cache" }); if (r.ok) await put(bucket(new URL(p, location.origin)), p, r); }));
    await self.skipWaiting();
  })());
});
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const keep = new Set([PAGES, STATIC, MEDIA]);
    for (const k of await caches.keys()) if (k.startsWith("stone-sw-") && !keep.has(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

// страница прислала список того, что уже загрузила, — докладываем недостающее
self.addEventListener("message", (e) => {
  const d = e.data || {};
  if (d.type !== "warm" || !Array.isArray(d.urls)) return;
  e.waitUntil(Promise.allSettled(d.urls.slice(0, 200).map(async (p) => {
    const u = new URL(p, location.origin);
    if (u.origin !== location.origin || u.pathname.startsWith("/api/")) return;
    const name = bucket(u);
    if (await caches.match(u.href, { cacheName: name })) return;
    const r = await fetch(u.href);
    if (r.ok) await put(name, u.href, r);
  })));
});

async function networkFirst(req, u) {
  // меню (?t=N из QR и т.п.) — одна запись "/stone/"; другие страницы — под своим адресом
  const key = u.pathname === "/stone/" || u.pathname === "/stone/index.html" ? "/stone/" : u.pathname;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 4000); // плохая сеть на пляже — не ждём вечно
    const r = await fetch(req, { signal: ctl.signal });
    clearTimeout(t);
    if (r.ok && r.type === "basic") put(PAGES, key, r.clone());
    return r;
  } catch {
    return (await caches.match(key, { cacheName: PAGES })) || (await caches.match(req, { ignoreSearch: true })) || new Response("<h1>Offline</h1>", { status: 503, headers: { "content-type": "text/html; charset=utf-8" } });
  }
}
async function cacheFirst(req, name) {
  const hit = await caches.match(req, { cacheName: name });
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok) put(name, req, r.clone());
  return r;
}
async function staleWhileRevalidate(req, e) {
  const hit = await caches.match(req, { cacheName: STATIC });
  const fresh = fetch(req).then((r) => { if (r.ok) put(STATIC, req, r.clone()); return r; });
  if (hit) { e.waitUntil(fresh.catch(() => {})); return hit; }
  return fresh;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);
  if (u.origin !== location.origin || u.pathname.startsWith("/api/") || u.pathname.startsWith("/stone/__")) return;
  if (req.mode === "navigate" || u.pathname === "/stone/" || u.pathname === "/stone/index.html") {
    if (u.pathname.startsWith("/stone/")) e.respondWith(networkFirst(req, u));
    return;
  }
  if (!u.pathname.startsWith("/stone/") && !u.pathname.startsWith("/fonts/")) return;
  const b = bucket(u);
  e.respondWith(b === MEDIA ? cacheFirst(req, MEDIA) : staleWhileRevalidate(req, e));
});
