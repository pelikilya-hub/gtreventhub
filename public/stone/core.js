// Общее ядро Stone Shop: переводы, хелперы, шина событий.
// Модули фич подключают свои строки через extendLang({ru:{...}, en:{...}})
// и слушают события через on('name', fn) — так им не нужно править app.js.
import { STRAINS, setDataLang } from "./data.js";

// ——— i18n ———
export const L = {
  ru: {
    fab: "Скрутить", builderTitle: "Скрути свой", builderSub: "КОНСТРУКТОР ДЖОЙНТА", reset: "Сброс", skip: "Пропустить ⏭",
    menu: "Меню", roll: "Скрутить джойнт", macro: "🔍 Макро", toJoint: "🌀 В джойнт", add: "В корзину", added: "Добавлено",
    perG: "/г", thc: "ТГК", cbd: "КБД", type: "Тип", indica: "Индика", sativa: "Сатива", hybrid: "Гибрид",
    terps: "Терпены", effects: "Эффект", flavor: "Вкус", weight: "Вес",
    s1k: "KOH PHANGAN · FULL MOON EDITION", s1t: ["Stone", "Shop"], s1l: "Крафтовые шишки острова, коктейли и самый честный конструктор джойнтов на Пангане. Смотри, нюхай глазами, крути.",
    s2k: "СОРТ НЕДЕЛИ", s2l: "Наведи макро-объектив: каждая трихома прорисована. Чем ближе — тем больше деталей.",
    s3k: "ИНТЕРАКТИВ", s3t: ["Скрути", "свой"], s3l: "Выбери сорта, бумагу, фильтр, способ, добавки и топпинги — и смотри, как мы его крутим. Потом можно поджечь 🔥",
    bannerK: "НОВОЕ · КОНСТРУКТОР", bannerT: "Собери джойнт мечты", bannerP: "Микс до 4 сортов, 7 видов бумаги, стеклянные типсы, киф, розин, золото. Реалистичная скрутка в реальном времени.",
    steps: ["Сорта", "Способ", "Бумага", "Фильтр", "Добавки", "Топпинги", "Скрутка"],
    st0: "Выбери сорта", st0h: "До 4 сортов. Двигай ползунок — сколько грамм каждого.",
    st1: "Способ курения", st1h: "От этого зависит форма и размер.", size: "Размер", tobacco: "Табак в сплифе",
    st2: "Бумага", st2h: "Сквозь тонкие видно смесь. Сквозь «стекло» — всё.", wrap: "Обёртка",
    st3: "Фильтр", st3h: "Типс держит форму и холодит дым.",
    st4: "Добавки внутрь", st4h: "Замешаем в смесь. Можно несколько.",
    st5: "Топпинги снаружи", st5h: "Для красоты и силы.",
    st6: "Всё готово", st6h: "Проверь состав и жми «Скрутить».",
    next: "Дальше →", rollIt: "🌀 Скрутить!", needStrain: "Выбери хотя бы один сорт",
    over: "Не влезет в {size} — возьми размер больше", grams: "г", blend: "Смесь",
    overMax: "Многовато на один: {size} вмещает {cap} г — убери ~{x} г", overBowl: "В чашу бонга влезает до {cap} г — убери ~{x} г",
    ph: { grind: "Гриндер", fill: "Засыпаем", addons: "Добавки", roll: "Крутим", twist: "Закручиваем кончик", toppings: "Топпинги", done: "Готово" },
    phs: { grind: "ПЕРЕМАЛЫВАЕМ ШИШКИ", fill: "РАВНОМЕРНО ПО БУМАГЕ", addons: "ЗАМЕШИВАЕМ ДОБАВКИ", roll: "ПОДВОРАЧИВАЕМ И ЗАКЛЕИВАЕМ", twist: "ТВИСТ + ТРАМБОВКА", toppings: "НАВОДИМ КРАСОТУ", done: "ТАПНИ ПО КОНЧИКУ, ЧТОБЫ ПОДЖЕЧЬ" },
    phB: { fill: "Набиваем чашу", addons: "Посыпаем сверху" }, phsB: { fill: "ПЛОТНО, НО НЕ ТУГО — ЧТОБЫ ТЯНУЛОСЬ", addons: "ДОБАВКИ — ПОВЕРХ ЧАШИ", done: "ТАПНИ ПО ЧАШЕ, ЧТОБЫ ПОДЖЕЧЬ" },
    phLit: "Горит", phsLit: "ЖМИ «ЗАТЯЖКА» ИЛИ ТАПНИ ПО ДЖОЙНТУ", phsLitB: "ЖМИ «ЗАТЯЖКА» — ПОЙДУТ ПУЗЫРИ",
    light: "🔥 Поджечь", puff: "💨 Затяжка", again: "↺ Ещё раз", edit: "✎ Изменить", share: "Скопировать рецепт", copied: "Рецепт скопирован",
    lvl: ["Земля", "Луна", "Марс", "Сатурн", "Другая галактика"], strength: "Уровень улёта",
    cart: "Заказ", empty: "Пока пусто", emptyS: "Добавь что-нибудь из меню", total: "Итого", table: "Номер столика или имя", order: "Оформить заказ",
    tkTitle: "Ваш заказ", tkShow: "Покажите номер бармену — принесём к столику.", tkClose: "Готово",
    jointNm: "Джойнт", mixOf: "микс", lamps: { studio: "Студия", uv: "UV Full Moon", sun: "Солнце" },
    help: "Щипок или колёсико — зум · тяни — двигай · двойной тап — ×4", tri: ["прозрачные", "мутные", "янтарные"],
    foot: "Stone Shop by GTR · Haad Rin, Koh Phangan · 20+ · Курение вредит вашему здоровью. Не садитесь за руль байка после.",
    cartAddJ: "{n} в корзине", fromG: "от", jointNms: { cone: "Джойнт", straight: "Джойнт", spliff: "Сплиф", blunt: "Блант", bong: "Бонг" },
    community: "Что говорят смокеры", reviews: "отзывов", feel: "Чувствуют", neg: "Побочки", refNote: "отзывы по родительской линии", medTHC: "медиана ТГК в мире", ourTHC: "наша партия",
  },
  en: {
    fab: "Roll one", builderTitle: "Roll your own", builderSub: "JOINT BUILDER", reset: "Reset", skip: "Skip ⏭",
    menu: "Menu", roll: "Roll a joint", macro: "🔍 Macro", toJoint: "🌀 Into a joint", add: "Add to order", added: "Added",
    perG: "/g", thc: "THC", cbd: "CBD", type: "Type", indica: "Indica", sativa: "Sativa", hybrid: "Hybrid",
    terps: "Terpenes", effects: "Effects", flavor: "Flavor", weight: "Weight",
    s1k: "KOH PHANGAN · FULL MOON EDITION", s1t: ["Stone", "Shop"], s1l: "Island craft flower, cocktails and the most honest joint builder on Phangan. Look closer, smell with your eyes, roll.",
    s2k: "STRAIN OF THE WEEK", s2l: "Point the macro lens: every trichome is drawn. The closer you get, the more detail appears.",
    s3k: "INTERACTIVE", s3t: ["Roll", "your own"], s3l: "Pick strains, paper, filter, method, add-ins and toppings — then watch us roll it. Then light it up 🔥",
    bannerK: "NEW · BUILDER", bannerT: "Build your dream joint", bannerP: "Mix up to 4 strains, 7 papers, glass tips, kief, rosin, gold. Realistic real-time rolling.",
    steps: ["Strains", "Method", "Paper", "Filter", "Add-ins", "Toppings", "Roll"],
    st0: "Pick strains", st0h: "Up to 4. Slide to set grams of each.",
    st1: "How you smoke", st1h: "Sets the shape and size.", size: "Size", tobacco: "Tobacco in spliff",
    st2: "Paper", st2h: "Thin papers show the mix. Clear ones show everything.", wrap: "Wrap",
    st3: "Filter", st3h: "A tip holds the shape and cools the smoke.",
    st4: "Add-ins", st4h: "Mixed inside. Pick as many as you like.",
    st5: "Toppings", st5h: "For looks and power.",
    st6: "All set", st6h: "Check the recipe and hit Roll.",
    next: "Next →", rollIt: "🌀 Roll it!", needStrain: "Pick at least one strain",
    over: "Won't fit in {size} — pick a bigger size", grams: "g", blend: "Blend",
    overMax: "Too much for one: {size} holds {cap} g — remove ~{x} g", overBowl: "A bong bowl holds up to {cap} g — remove ~{x} g",
    ph: { grind: "Grinding", fill: "Filling", addons: "Add-ins", roll: "Rolling", twist: "Twisting the tip", toppings: "Toppings", done: "Done" },
    phs: { grind: "BREAKING DOWN THE BUDS", fill: "SPREAD EVENLY", addons: "MIXING IN EXTRAS", roll: "TUCK, ROLL, LICK", twist: "TWIST + PACK", toppings: "MAKING IT PRETTY", done: "TAP THE TIP TO LIGHT IT" },
    phB: { fill: "Packing the bowl", addons: "Topping it off" }, phsB: { fill: "FIRM, NOT TIGHT — SO IT DRAWS", addons: "EXTRAS GO ON TOP", done: "TAP THE BOWL TO LIGHT IT" },
    phLit: "Lit", phsLit: "PRESS PUFF OR TAP THE JOINT", phsLitB: "PRESS PUFF AND WATCH IT BUBBLE",
    light: "🔥 Light it", puff: "💨 Puff", again: "↺ Again", edit: "✎ Edit", share: "Copy recipe", copied: "Recipe copied",
    lvl: ["Earth", "Moon", "Mars", "Saturn", "Another galaxy"], strength: "Altitude",
    cart: "Order", empty: "Nothing yet", emptyS: "Add something from the menu", total: "Total", table: "Table number or name", order: "Place order",
    tkTitle: "Your order", tkShow: "Show this number at the bar — we’ll bring it to your table.", tkClose: "Done",
    jointNm: "Joint", mixOf: "mix", lamps: { studio: "Studio", uv: "UV Full Moon", sun: "Sunlight" },
    help: "Pinch or wheel to zoom · drag to move · double-tap ×4", tri: ["clear", "cloudy", "amber"],
    foot: "Stone Shop by GTR · Haad Rin, Koh Phangan · 20+ · Smoking harms your health. Don’t ride a scooter after.",
    cartAddJ: "{n} added", fromG: "from", jointNms: { cone: "Joint", straight: "Joint", spliff: "Spliff", blunt: "Blunt", bong: "Bowl" },
    community: "What smokers say", reviews: "reviews", feel: "They feel", neg: "Side effects", refNote: "reviews for the parent line", medTHC: "worldwide median THC", ourTHC: "our batch",
  },
};
// Безопасное чтение localStorage: битый JSON, чужой тип или запрет хранилища → fallback.
// check(v) — проверка формы (Array.isArray и т.п.); не прошла — тоже fallback.
export function readJSON(key, fallback, check) {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null) return fallback;
    const v = JSON.parse(raw);
    return v != null && (!check || check(v)) ? v : fallback;
  } catch { return fallback; }
}
export const readStr = (key, d = "") => { try { return localStorage.getItem(key) ?? d; } catch { return d; } };
export const store = (key, v) => { try { localStorage.setItem(key, typeof v === "string" ? v : JSON.stringify(v)); } catch {} };
// HTML-экранирование для шаблонов с пользовательским текстом
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// язык — только известный (ru/en), иначе по браузеру
const storedLang = readStr("stone.lang");
export let lang = L[storedLang] ? storedLang : (navigator.language || "ru").startsWith("ru") ? "ru" : "en";
setDataLang(lang);
export const T = (k) => L[lang][k] ?? L.ru[k] ?? k;
export const tr = (o) => (o && typeof o === "object" ? o[lang] ?? o.ru : o);
export const $ = (s, r = document) => r.querySelector(s);
export const el = (tag, attrs = {}, html = "") => { const e = document.createElement(tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (html) e.innerHTML = html; return e; };
export const baht = (n) => `${Math.round(n).toLocaleString("en-US")} ฿`;
export const strainById = (id) => STRAINS.find((s) => s.id === id);
export const buzz = (ms = 8) => navigator.vibrate && navigator.vibrate(ms);
export const fmtG = (g) => (Math.round(g * 10) / 10).toString();

export function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("on");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("on"), 1800);
}

export function setLang(l) {
  if (!L[l]) return;
  lang = l;
  setDataLang(l);
  store("stone.lang", l);
  emit("lang", l);
}
export function extendLang(dict) {
  for (const k of Object.keys(dict)) Object.assign(L[k] || (L[k] = {}), dict[k]);
}

// Шина событий: "lang", "menu:rendered", "sheet:open", "cart:changed", "order:placed", "roll:phase", "roll:done", "builder:open" …
const bus = new Map();
export function on(name, fn) { (bus.get(name) || bus.set(name, new Set()).get(name)).add(fn); return () => bus.get(name).delete(fn); }
export function emit(name, data) { for (const fn of bus.get(name) || []) { try { fn(data); } catch (e) { console.error(e); } } }

// Реестр функций приложения: app.js кладёт сюда openSheet, openBuilder, addToCart, …
export const api = {};
let isReady = false;
export function onReady(fn) { if (isReady) fn(); else on("ready", fn); }
export function markReady() { isReady = true; emit("ready"); }

// ——— движение, плотность пикселей, простой ———
const rmq = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
export let reducedMotion = !!(rmq && rmq.matches);
rmq?.addEventListener?.("change", (e) => { reducedMotion = e.matches; emit("motion", reducedMotion); });
// dpr тяжёлого холста: не выше max и не больше budget пикселей подложки (телефон с dpr 3 не рисует 9× пикселей)
export function canvasDpr(w, h, { max = 2, budget = 1.2e6, min = 1 } = {}) {
  const d = Math.min(max, window.devicePixelRatio || 1);
  return Math.max(Math.min(min, d), Math.min(d, Math.sqrt(budget / Math.max(1, w * h))));
}
// работа в простое; в Safari нет requestIdleCallback — таймер с честным «бюджетом»
export function idle(fn, timeout = 1500) {
  if (window.requestIdleCallback) return requestIdleCallback(fn, { timeout });
  return setTimeout(() => { const t0 = performance.now(); fn({ didTimeout: false, timeRemaining: () => Math.max(0, 12 - (performance.now() - t0)) }); }, 40);
}

// ——— слои: «Назад» и Esc закрывают верхний оверлей, фокус заперт внутри и возвращается ———
// Подключение: registerLayer(".my-panel", { close: () => closeMyPanel(), label: (el) => T("...") }).
// Без регистрации слоем считается любой [role=dialog][aria-modal=true] или [data-layer] с классом "on".
// История: пока открыт хоть один слой, поверх стоит одна «защитная» запись; «Назад» её съедает
// и закрывает верхний слой, а если слои остались — запись ставится заново.
const layerDefs = [];
export const layers = []; // открытые: { el, def, back — куда вернуть фокус, z, t }
export const FOCUSABLE = 'button:not([disabled]),[href],input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
const AUTO = '[role="dialog"][aria-modal="true"],[data-layer]';
// guard — мы стоим на своей защитной записи; backPending — наш history.back() ещё в пути.
// Запись помечена токеном вкладки: back() зовём, только если текущая запись — наша.
const GID = Math.random().toString(36).slice(2, 10);
let guard = false, backPending = false, unguardT = 0, lastHit = null;
const defOf = (n) => layerDefs.find((d) => n.matches(d.sel)) || (n.matches(AUTO) ? {} : null);
const layerOpen = (n, d) => n.isConnected && (d.isOpen ? d.isOpen(n) : n.classList.contains("on"));
export const topLayer = () => layers.reduce((a, b) => (!a || b.z > a.z || (b.z === a.z && b.t >= a.t) ? b : a), null);
export function registerLayer(sel, opts = {}) { layerDefs.push({ sel, ...opts }); document.querySelectorAll(sel).forEach(scanLayer); }
export function scanLayer(n) {
  if (!n || n.nodeType !== 1) return;
  const i = layers.findIndex((l) => l.el === n);
  const d = i >= 0 ? layers[i].def : defOf(n);
  if (!d) return;
  const open = layerOpen(n, d);
  if (open && i < 0) openedLayer(n, d);
  else if (!open && i >= 0) closedLayer(i);
}
function openedLayer(n, d) {
  const a = document.activeElement;
  const back = a && a !== document.body && !n.contains(a) ? a : lastHit;
  layers.push({ el: n, def: d, back, z: parseInt(getComputedStyle(n).zIndex, 10) || 0, t: performance.now() });
  if (!n.hasAttribute("tabindex")) n.setAttribute("tabindex", "-1");
  if (d.label) n.setAttribute("aria-label", d.label(n));
  // фокус внутрь (если модуль сам не поставил, как поиск — на своё поле)
  setTimeout(() => { if (layers.some((l) => l.el === n) && !n.contains(document.activeElement)) n.focus({ preventScroll: true }); }, 30);
  syncGuard();
  emit("layer:open", n);
}
function closedLayer(i) {
  const [l] = layers.splice(i, 1);
  const top = topLayer(), b = l.back;
  if (l.el.contains(document.activeElement) || document.activeElement === document.body) {
    if (b && b.isConnected && (!top || top.el.contains(b)) && b.getClientRects().length) b.focus({ preventScroll: true });
    else if (top) top.el.focus({ preventScroll: true });
  }
  syncGuard();
  emit("layer:close", l.el);
}
// закрыть верхний (или указанный) слой его же функцией; запасной путь — кнопка ✕ или снять "on"
export function closeLayer(l = topLayer()) {
  if (!l) return false;
  const n = l.el;
  try {
    if (l.def.close) l.def.close(n);
    else { const x = n.querySelector('[data-close],.x,[aria-label="close" i],[aria-label="закрыть" i]'); if (x) x.click(); else n.classList.remove("on"); }
  } catch (e) { console.error(e); }
  if (layerOpen(n, l.def) && !l.def.isOpen) n.classList.remove("on");
  scanLayer(n);
  return true;
}
function syncGuard() {
  clearTimeout(unguardT);
  if (layers.length) {
    // свой back() ещё не долетел: pushState сейчас лёг бы не туда — дождёмся popstate
    if (backPending || guard) return;
    guard = true;
    history.pushState({ ...(history.state || {}), stoneLayer: GID }, "");
  } else if (guard) {
    // закрыли кнопкой — убираем свою запись; пауза ловит «закрыл одно → сразу открыл другое»
    unguardT = setTimeout(() => {
      if (layers.length || !guard) return;
      guard = false;
      // сверху чужая запись (хеш, другой модуль) — не уходим назад, иначе вылетим со страницы
      if (history.state?.stoneLayer !== GID) return;
      backPending = true;
      history.back();
    }, 80);
  }
}
addEventListener("popstate", () => {
  if (backPending) { backPending = false; if (layers.length) syncGuard(); return; }
  // вернулись НА свою защитную запись (назад с хеша поверх неё) — слой не трогаем
  if (history.state?.stoneLayer === GID) { guard = true; return; }
  if (!guard) return;
  guard = false;
  closeLayer();
  if (layers.length) syncGuard();
});
if (history.state?.stoneLayer) history.replaceState({ ...history.state, stoneLayer: 0 }, "");
// Esc и Tab: захват на window раньше обработчиков модулей
addEventListener("keydown", (e) => {
  if (!layers.length || e.defaultPrevented || e.isComposing) return;
  // фокус в чужом модальном окне (пульт персонала и т.п.) — клавиатура его, не наша
  const own = document.activeElement?.closest?.('[role="dialog"][aria-modal="true"]');
  if (own && !layers.some((l) => l.el === own)) return;
  if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); closeLayer(); }
  else if (e.key === "Tab") trapTab(e);
}, true);
function trapTab(e) {
  const top = topLayer();
  const f = [...top.el.querySelectorAll(FOCUSABLE)].filter((x) => x.getClientRects().length && !x.closest('[inert],[aria-hidden="true"]') && getComputedStyle(x).visibility !== "hidden");
  const a = document.activeElement;
  if (!f.length) { e.preventDefault(); top.el.focus(); return; }
  const first = f[0], last = f[f.length - 1];
  if (!top.el.contains(a)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
  else if (e.shiftKey && (a === first || a === top.el)) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
}
addEventListener("pointerdown", (e) => { const h = e.target.closest?.(FOCUSABLE); if (h) lastHit = h; }, true);
// слои ловим по смене класса — модулям не нужно ничего вызывать
new MutationObserver((recs) => {
  for (const r of recs) {
    if (r.type === "attributes") scanLayer(r.target);
    else {
      r.addedNodes.forEach(scanLayer);
      if (r.removedNodes.length) for (let i = layers.length - 1; i >= 0; i--) if (!layers[i].el.isConnected) closedLayer(i);
    }
  }
}).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
