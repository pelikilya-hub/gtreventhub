// Сервис-воркер Stone Shop: меню работает без сети.
// Область — /stone/ (gtrevent.com: корневой /sw.js там — пуши GTR, его не трогаем) или «/»
// на stone.bangtaostyle.com, где меню открывается с корня (QR ведут на /?t=N); там /stone/sw.js
// отдаётся с Service-Worker-Allowed: / (scripts/build-stone-site.mjs → _headers).
// Кэши с префиксом stone-sw-; кэш миниатюр stone-render-* ведёт страница (thumbs.js).
//  • страница (index.html) — сеть первой, при обрыве — из кэша;
//  • js/css/manifest — тоже сеть первой: свежий index.html со старым core.js из кэша
//    ломал импорты после выкатки. Страница, открытая из кэша (офлайн), берёт модули
//    из кэша целиком — версии внутри одной загрузки не смешиваются;
//  • картинки, иконки — из кэша сразу, в фоне сверяемся с сетью (фото, пересобранные
//    под тем же именем, доезжают со следующего открытия); шрифты с версией в имени — кэш;
//  • /api/* — только сеть (очередь заказов — в order.js).
// V подменяет сборка stone-сайта хешем файлов; на gtrevent.com свежесть держит «сеть первой».
const V = "stone-sw-v3";
const PAGES = V + "-pages", STATIC = V + "-static", MEDIA = "stone-sw-media-1"; // медиа переживают смену версии
const CORE = [
  "/stone/", "/stone/stone.css", "/stone/core.js", "/stone/app.js", "/stone/data.js", "/stone/bud.js", "/stone/roll.js", "/stone/art.js",
  "/stone/thumbs.js", "/stone/shell.js", "/stone/shell.css", "/stone/manifest.webmanifest", "/stone/icon.svg", "/stone/icons/icon-192.png",
  // ленивые части, которые иначе не попадут в кэш до первого открытия: кодировщик QR (#qr, ТВ) и фон интро макро
  "/stone/vendor/qrcode.min.js", "/stone/img/white-widow-trichomes-bg.webp",
  // система GTR: кнопки, значки (спрайт), подписи
  "/stone/ui.js", "/stone/buttons.css", "/stone/gtr-icons.css", "/stone/gtr-icons.svg",
  // режимы бара (ТВ, пульт, QR-карточки, звук) — ТВ должен подниматься и без сети
  "/stone/tv.js", "/stone/tv.css", "/stone/qr.js", "/stone/qr.css", "/stone/staff.js", "/stone/staff.css", "/stone/overrides.js", "/stone/sfx.js",
  // рендеры GTR над сгибом (герой 1–3, ТВ) и их размытые фоны (ТВ, пульт, QR, квиз)
  "/stone/img/gtr-store-1600.webp", "/stone/img/gtr-den-1600.webp", "/stone/img/gtr-lounge-1600.webp",
  // их облегчённые версии для низкого горизонтального экрана (stone.css, max-height 520px): гость, ни разу
  // не повернувший телефон онлайн, офлайн в альбомной ориентации иначе видел бы пустой тёмный герой
  "/stone/img/gtr-store-900.webp", "/stone/img/gtr-den-900.webp", "/stone/img/gtr-lounge-900.webp",
  // живой фон главной: вентилятор (hero-live.js)
  "/stone/hero-live.js", "/stone/img/gtr-store-fan-plate.webp", "/stone/img/gtr-store-fan-hub.webp",
  "/stone/img/gtr-store-bg.webp", "/stone/img/gtr-den-bg.webp", "/stone/img/gtr-lounge-bg.webp",
  // шрифты, на которые ссылается stone.css (кириллица и латиница): без них офлайн-меню падает на системный шрифт
  "/fonts/g/unbounded-cyrillic-13.woff2", "/fonts/g/unbounded-latin-15.woff2",
  "/fonts/g/golos-text-cyrillic-1.woff2", "/fonts/g/golos-text-latin-3.woff2", "/fonts/g/jetbrains-mono-latin-7.woff2",
];

const put = (name, req, res) => caches.open(name).then((c) => c.put(req, res)).catch(() => {});
const ROOT = () => self.registration.scope === location.origin + "/"; // меню живёт на корне домена
const isMenu = (p) => p === "/stone/" || p === "/stone/index.html" || (ROOT() && (p === "/" || p === "/index.html"));
const bucket = (u) => (isMenu(u.pathname) ? PAGES : /\.(png|webp|jpe?g|gif|svg|ico|woff2?)$/.test(u.pathname) ? MEDIA : STATIC);
// клиент (вкладка) → как получена её страница: "net" или "cache" (офлайн)
const MODE = new Map();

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

async function networkFirst(req, u, e) {
  // меню (?t=N из QR, корень stone-домена) — одна запись "/stone/"; другие страницы — под своим адресом
  const key = isMenu(u.pathname) ? "/stone/" : u.pathname;
  const mark = (m) => { if (e.resultingClientId) MODE.set(e.resultingClientId, m); if (MODE.size > 50) MODE.delete(MODE.keys().next().value); };
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 4000); // плохая сеть на пляже — не ждём вечно
    const r = await fetch(req, { signal: ctl.signal });
    clearTimeout(t);
    if (r.ok && r.type === "basic") put(PAGES, key, r.clone());
    mark("net");
    return r;
  } catch {
    mark("cache");
    return (await caches.match(key, { cacheName: PAGES })) || (await caches.match(req, { ignoreSearch: true })) || new Response("<h1>Offline</h1>", { status: 503, headers: { "content-type": "text/html; charset=utf-8" } });
  }
}
// модули и стили: сеть первой (через HTTP-кэш браузера — обычно 304), при обрыве — кэш
async function freshFirst(req, e) {
  if (MODE.get(e.clientId) === "cache") return (await caches.match(req, { cacheName: STATIC })) || fetch(req);
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch(req, { signal: ctl.signal });
    clearTimeout(t);
    if (r.ok) put(STATIC, req, r.clone());
    return r;
  } catch (err) {
    const hit = await caches.match(req, { cacheName: STATIC }) || await caches.match(req, { cacheName: STATIC, ignoreSearch: true });
    if (hit) return hit;
    throw err;
  }
}
async function cacheFirst(req, name) {
  const hit = await caches.match(req, { cacheName: name });
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok) put(name, req, r.clone());
  return r;
}
async function staleWhileRevalidate(req, e, name) {
  const hit = await caches.match(req, { cacheName: name });
  const fresh = fetch(req).then((r) => { if (r.ok) put(name, req, r.clone()); return r; });
  if (hit) { e.waitUntil(fresh.catch(() => {})); return hit; }
  return fresh;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);
  if (u.protocol !== "https:" && u.protocol !== "http:") return; // blob:, data:, расширения — не наше
  if (u.origin !== location.origin || u.pathname.startsWith("/api/") || u.pathname.startsWith("/stone/__")) return;
  if (req.mode === "navigate" || isMenu(u.pathname)) {
    if (u.pathname.startsWith("/stone/") || isMenu(u.pathname)) e.respondWith(networkFirst(req, u, e));
    return;
  }
  if (!u.pathname.startsWith("/stone/") && !u.pathname.startsWith("/fonts/")) return;
  const b = bucket(u);
  if (b === MEDIA) e.respondWith(u.pathname.startsWith("/fonts/") ? cacheFirst(req, MEDIA) : staleWhileRevalidate(req, e, MEDIA));
  else e.respondWith(freshFirst(req, e));
});
