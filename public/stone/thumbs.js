// Ленивые миниатюры и кэш тяжёлых рендеров.
//  • lazyArt(item, size) / lazyThumb(item, px) — холст-заглушка с шиммером; рисуем, когда он
//    подъезжает к экрану (IntersectionObserver), в простое (requestIdleCallback), ближние — первыми.
//    Когда экран дорисован и пользователь ничего не трогает — догоняем остальное в фоне;
//  • мастера шишек (bud.js, 360 px) и крупные рендеры (герой, шторка) лежат в Cache Storage:
//    ключ = вид + id + размер + хэш параметров сорта (+ хэш функции рисования у крупных), а имя кэша
//    несёт версию рендера и отпечаток кода отрисовки — повторный визит без перерисовки, но и без
//    старых снимков после выкатки новой отрисовки.
import { STRAINS } from "./data.js";
import { budThumb, hasThumb, primeThumb, thumbHooks, THUMB_MASTER, buildBud, renderBud } from "./bud.js";
import { productArt } from "./art.js";
import { api, idle, layers } from "./core.js";

// FNV-1a
const fnv = (s) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
};
// RV — ручная версия отрисовки. Поднять, если поменялся вид шишки в bud.js (90d5420 переделал чашечки,
// пестики, листья и трихомы, а RV остался 1 — вернувшиеся гости так и видели старые снимки из кэша).
// Страховка от той же ошибки: в имя кэша входит отпечаток исходного текста функций отрисовки, которые
// реально исполняются (buildBud, renderBud, budThumb): правка их тела сама сбрасывает кэш при следующем
// визите. Правка только во вспомогательных функциях bud.js (calyxPath, drawTrichomes, …) отпечаток
// не меняет — тогда поднимите RV. Чужие версии кэша удаляет уборка ниже.
const RV = 2;
const CODE = fnv([buildBud, renderBud, budThumb].map(String).join("\n"));
const CN = `stone-render-v${RV}-${CODE}`;
const CACHE_OK = typeof caches !== "undefined" && window.isSecureContext;
const byId = (id) => STRAINS.find((s) => s.id === id);

// хэш параметров рендера: поменяли сорт в data.js — старый снимок не подойдёт
const hashOf = (v) => fnv(JSON.stringify(v) + "|" + RV);
// у крупных рендеров (герой, шторка) кадр задаёт функция рисования из app.js (масштаб, центр) —
// её текст тоже в ключе (&d=), иначе новая компоновка показала бы старый снимок
const urlOf = (kind, st, px, draw) => `/stone/__render/${kind}-${st.id}-${px}?h=${hashOf(st.bud)}${draw ? "&d=" + fnv(String(draw)) : ""}`;

// ——— Cache Storage ———
let store = null;
const openStore = () => (store ||= CACHE_OK ? caches.open(CN).catch(() => null) : Promise.resolve(null));
async function load(url) {
  const c = await openStore();
  const r = c && (await c.match(url));
  if (!r) return null;
  const bmp = await createImageBitmap(await r.blob());
  const cv = document.createElement("canvas");
  cv.width = bmp.width; cv.height = bmp.height;
  cv.getContext("2d").drawImage(bmp, 0, 0);
  bmp.close?.();
  return cv;
}
function save(url, cv) {
  if (!CACHE_OK) return;
  idle(() => cv.toBlob(async (b) => {
    const c = b && (await openStore());
    if (!c) return;
    await c.put(url, new Response(b, { headers: { "content-type": b.type } })).catch(() => {});
    // тот же снимок с другим хэшем (старые параметры или старая функция рисования) больше не нужен
    try {
      const want = new URL(url, location.href).href;
      for (const r of await c.keys(url, { ignoreSearch: true })) if (r.url !== want) c.delete(r);
    } catch {}
  }, "image/webp", 0.92));
}

// мастера шишек: при старте поднимаем снимки из кэша, свежие рендеры сохраняем
const restoring = new Map(), settled = new Set();
function restore(st) {
  if (!restoring.has(st.id)) restoring.set(st.id, load(urlOf("bud", st, THUMB_MASTER)).then((cv) => { if (cv && !hasThumb(st)) primeThumb(st, cv); return !!cv; }).catch(() => false).finally(() => { settled.add(st.id); pump(); }));
  return restoring.get(st.id);
}
if (CACHE_OK) STRAINS.forEach((st) => st.bud && restore(st));
thumbHooks.onRender = (st, cv, lamp) => { if (lamp === "studio") save(urlOf("bud", st, THUMB_MASTER), cv); };

// уборка: чужие версии кэша и снимки с устаревшим хэшем
if (CACHE_OK) setTimeout(() => idle(async () => {
  try {
    for (const k of await caches.keys()) if (k.startsWith("stone-render-") && k !== CN) caches.delete(k);
    const c = await openStore();
    for (const req of (c && (await c.keys())) || []) {
      const u = new URL(req.url), m = u.pathname.match(/^\/stone\/__render\/[a-z]+-(.+)-\d+$/);
      const st = m && byId(m[1]);
      if (!st || u.searchParams.get("h") !== hashOf(st.bud)) c.delete(req);
    }
  } catch {}
}), 8000);

// ——— крупные рендеры (герой, шторка): память (LRU) → Cache Storage → рендер в простое ———
const big = new Map();
export async function cachedRender(kind, st, px, draw) {
  const url = urlOf(kind, st, px, draw);
  let cv = big.get(url);
  if (cv) { big.delete(url); big.set(url, cv); return cv; }
  cv = await load(url).catch(() => null);
  if (!cv) {
    cv = await new Promise((res) => idle(() => {
      const c = document.createElement("canvas");
      c.width = c.height = px;
      draw(c.getContext("2d"), px);
      res(c);
    }, 300));
    save(url, cv);
  }
  big.set(url, cv);
  if (big.size > 6) big.delete(big.keys().next().value);
  return cv;
}

// ——— ленивые холсты ———
const pend = new Set(); // ещё не у экрана
const queue = new Set(); // у экрана — в работу
let io = null, pumping = false, lastInput = 0;
for (const ev of ["pointerdown", "keydown", "wheel", "touchmove"]) addEventListener(ev, () => (lastInput = performance.now()), { passive: true, capture: true });

function paint(j, src, fade = true) {
  const c = j.c, g = c.getContext("2d");
  g.clearRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = "high";
  g.drawImage(src, 0, 0, c.width, c.height);
  c.classList.remove("lz");
  if (fade) c.classList.add("lz-in");
  pend.delete(j); queue.delete(j);
  io && io.unobserve(c);
  delete c._lz;
}
const cheap = (it) => !it.bud || hasThumb(it);
const srcOf = (j) => (j.it.bud ? budThumb(j.it, j.size) : productArt(j.it, j.size));
function dist(j) { const r = j.c.getBoundingClientRect(); return Math.abs(r.top + r.height / 2 - innerHeight / 2) + Math.abs(r.left + r.width / 2 - innerWidth / 2) * 0.5; }

function pump() {
  if (pumping || !(queue.size || pend.size)) return;
  pumping = true;
  idle((dl) => {
    pumping = false;
    let heavy = false, waiting = 0;
    const list = [...queue].filter((j) => j.c.isConnected || (queue.delete(j), false)).sort((a, b) => dist(a) - dist(b));
    for (const j of list) {
      if (!cheap(j.it)) {
        if (restoring.has(j.it.id) && !settled.has(j.it.id)) { waiting++; continue; } // снимок из кэша вот-вот будет
        if (heavy) continue; // один тяжёлый рендер за заход — между ними браузер успевает отрисовать кадр
        heavy = true;
      } else if (heavy || (dl.timeRemaining() < 2 && !dl.didTimeout)) break;
      paint(j, srcOf(j));
    }
    // фоновый догон: видимое готово, экран не трогают — дорисуем ближайший невидимый
    // поверх открыт слой (ролл, макро, карточка) или ТВ — сетку не видно, не отнимаем у них кадры
    const busy = layers.length > 0 || document.body.classList.contains("tv-on");
    if (!queue.size && pend.size && !busy && !document.hidden && performance.now() - lastInput > 1500) {
      let best = null, bd = Infinity;
      for (const j of pend) {
        if (!j.c.isConnected) { pend.delete(j); io && io.unobserve(j.c); continue; }
        const d = dist(j);
        if (d < bd) { bd = d; best = j; }
      }
      if (best) { pend.delete(best); queue.add(best); }
    }
    if (queue.size > waiting) setTimeout(pump, 0);
    else if (pend.size) setTimeout(pump, busy ? 2000 : 700);
  }, 800);
}
function watch(j) {
  io ||= new IntersectionObserver((ents) => {
    for (const e of ents) {
      const j = e.isIntersecting && e.target._lz;
      if (j) { pend.delete(j); queue.add(j); io.unobserve(e.target); }
    }
    pump();
  }, { rootMargin: "60% 25% 60% 25%" });
  j.c._lz = j;
  pend.add(j);
  io.observe(j.c);
  pump();
}
function make(it, n) {
  const c = document.createElement("canvas");
  c.width = c.height = n;
  c.setAttribute("aria-hidden", "true");
  const j = { c, it, size: n };
  if (it.bud && hasThumb(it)) paint(j, srcOf(j), false); // уже в памяти — сразу, без заглушки
  else { c.className = "lz"; watch(j); }
  return c;
}
// холст size×size (карточки меню, строки конструктора)
export const lazyArt = (it, size) => make(it, size);
// холст под css-размер px с учётом dpr (для модулей, которые сами задают размер)
export const lazyThumb = (it, px = 56) => make(it, Math.min(THUMB_MASTER, Math.round(px * Math.min(2, devicePixelRatio || 1))));

// один раз выполнить fn, когда el подъедет к экрану (и браузер свободен)
export function whenNear(node, fn, margin = "100% 0px") {
  const o = new IntersectionObserver((ents) => { if (ents.some((e) => e.isIntersecting)) { o.disconnect(); idle(fn, 500); } }, { rootMargin: margin });
  o.observe(node);
  return () => o.disconnect();
}

api.lazyThumb = lazyThumb;
api.lazyArt = lazyArt;
