// Правки персонала поверх data.js: цена, наличие (stock:false → SOLD OUT), «хит недели».
// Подключён в index.html ДО app.js: модули исполняются по порядку, поэтому правки
// ложатся на STRAINS/PRODUCTS раньше первого рендера меню. Если модуль всё же
// загрузился позже (его импортирует staff.js), он сам пересоберёт меню.
// Хранится в localStorage stone.overrides — у каждого устройства свои правки.
import { STRAINS, PRODUCTS } from "./data.js";
import { api, emit } from "./core.js";

export const OV_KEY = "stone.overrides";
export const ALL = [...STRAINS, ...PRODUCTS];
export const byId = (id) => ALL.find((x) => x.id === id);
// исходные значения из data.js — для сброса и пометки «изменено»
export const BASE = Object.fromEntries(ALL.map((it) => [it.id, { price: it.price, stock: it.stock !== false }]));

const empty = () => ({ v: 1, at: 0, hit: null, items: {} });

// Чистим всё, что пришло из localStorage или из импортированного файла
export function normalize(o) {
  const out = empty();
  if (!o || typeof o !== "object") return out;
  out.at = Number(o.at) || 0;
  const h = byId(o.hit);
  out.hit = h && h.bud ? h.id : null;
  const src = o.items && typeof o.items === "object" ? o.items : {};
  for (const [id, x] of Object.entries(src)) {
    const b = BASE[id];
    if (!b || !x || typeof x !== "object") continue;
    const r = {};
    const p = Math.round(Number(x.price));
    if (Number.isFinite(p) && p > 0 && p <= 1e6 && p !== b.price) r.price = p;
    if (typeof x.stock === "boolean" && x.stock !== b.stock) r.stock = x.stock;
    if (Object.keys(r).length) out.items[id] = r;
  }
  return out;
}

export function loadOv() {
  try { return normalize(JSON.parse(localStorage.getItem(OV_KEY) || "null")); } catch { return empty(); }
}

export function applyOv(o = loadOv()) {
  for (const it of ALL) {
    const b = BASE[it.id], x = o.items[it.id] || {};
    it.price = x.price ?? b.price;
    if ((x.stock ?? b.stock) === false) it.stock = false; else delete it.stock;
    delete it.hit;
  }
  const h = byId(o.hit);
  if (h) h.hit = true;
  applied = true;
  emit("overrides", o);
  return o;
}

export function saveOv(o) {
  const n = normalize(o);
  n.at = Date.now();
  try { localStorage.setItem(OV_KEY, JSON.stringify(n)); } catch {}
  return applyOv(n);
}

// пересобрать герой и меню с новыми ценами/наличием (если app.js уже отрисовал)
export function refreshMenu() { if (api.applyLang) api.applyLang(); }

export let applied = false;
applyOv();
if (api.buildMenu) refreshMenu();

// правки из другой вкладки на этом же устройстве (пульт открыт рядом с ТВ)
addEventListener("storage", (e) => { if (e.key === OV_KEY) { applyOv(); refreshMenu(); } });
