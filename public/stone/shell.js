// Оболочка Stone Shop: навигация «Назад», доступность, офлайн (PWA) и адаптивное качество сцены.
//  • все оверлеи — слои core.js: «Назад»/Esc закрывают верхний, фокус заперт внутри и возвращается;
//  • подписи иконок-кнопок, aria-pressed/aria-current, стрелки внутри групп кнопок, ссылка «к меню»,
//    фокус не теряется, когда конструктор перерисовывает шаг;
//  • сервис-воркер /stone/sw.js (scope /stone/) + прогрев кэша тем, что страница уже загрузила;
//  • сцена скрутки сама снижает плотность пикселей, если кадры не успевают.
import { STRAINS, PRODUCTS } from "./data.js";
import { lang, T, $, el, extendLang, on, onReady, api, registerLayer, topLayer, layers, canvasDpr, reducedMotion, FOCUSABLE } from "./core.js";
import { ic, lbl, setLabel } from "./ui.js";

extendLang({
  ru: {
    shSkip: "Перейти к меню", shClose: "Закрыть", shLang: "Язык: переключить на English", shCart: "Заказ, позиций", shPrev: "Предыдущий слайд", shNext: "Следующий слайд",
    shStepBack: "Предыдущий шаг", shZoom: "Зум макро", shMinus: "Убрать одну", shPlus: "Добавить ещё", shGrams: "граммы", shTobacco: "Доля табака",
    shMacro: "Макро-просмотр", shStage: "Скрутка джойнта", shBuilder: "Конструктор джойнта", shTicket: "Ваш заказ", shDeck: "Stone Shop — витрина", shSlide: "Слайд {i} из {n}",
    shOffline: "Офлайн", shOfflineS: "меню из кэша", shH1: "Stone Shop by GTR — меню",
  },
  en: {
    shSkip: "Skip to menu", shClose: "Close", shLang: "Language: switch to Русский", shCart: "Order, items", shPrev: "Previous slide", shNext: "Next slide",
    shStepBack: "Previous step", shZoom: "Macro zoom", shMinus: "Remove one", shPlus: "Add one more", shGrams: "grams", shTobacco: "Tobacco share",
    shMacro: "Macro viewer", shStage: "Rolling the joint", shBuilder: "Joint builder", shTicket: "Your order", shDeck: "Stone Shop — showcase", shSlide: "Slide {i} of {n}",
    shOffline: "Offline", shOfflineS: "menu from cache", shH1: "Stone Shop by GTR — menu",
  },
});

// ——— слои ———
const dialog = (sel) => { const n = $(sel); if (n) { n.setAttribute("role", "dialog"); n.setAttribute("aria-modal", "true"); } };
["#macro", "#builder", "#stage", "#drawer", "#ticket"].forEach(dialog);
const call = (fn) => () => api[fn] && api[fn]();
registerLayer("#sheet", { close: call("closeSheet"), label: (n) => n.querySelector("h3")?.textContent || T("menu") });
registerLayer("#macro", { close: call("closeMacro"), label: () => `${T("shMacro")}: ${$("#mTitle")?.textContent || ""}` });
registerLayer("#builder", { close: call("closeBuilder"), label: () => T("shBuilder") });
registerLayer("#stage", { close: () => (api.closeStage ? api.closeStage() : $("#stage").classList.remove("on")), label: () => T("shStage") });
registerLayer("#drawer", { close: call("closeCart"), label: () => T("cart") });
registerLayer("#ticket", { close: (n) => (n.querySelector("#tkX") ? n.querySelector("#tkX").click() : n.classList.remove("on")), label: () => T("shTicket") });
registerLayer("#dSearch", { close: call("closeSearch"), label: () => lbl("search") });
registerLayer(".dq", { close: call("closeQuiz"), label: () => lbl("quiz") });
registerLayer(".d-cs", { close: call("closeCompare") });
registerLayer("#bxModal", { close: (n) => (n.querySelector("#bxX") ? n.querySelector("#bxX").click() : n.classList.remove("on")) });
// ярлык «Скрутить джойнт» (/stone/#roll): хэш убирает сам app.js (и на холодном старте), здесь — подстраховка
on("route", (h) => { if (h === "#roll" && location.hash === "#roll") history.replaceState(history.state, "", location.pathname + location.search); });
// прокрутка под оверлеями: body.lock держится, пока открыт хоть один слой или полноэкранный режим (ТВ, QR, пульт),
// а не по флажку каждого оверлея — внутренняя шторка, закрываясь, больше не «отпускает» меню под поиском или сравнением
const FULL = ["tv-on", "qr-on", "sf-on"];
function syncLock() {
  const b = document.body.classList, want = layers.length > 0 || FULL.some((c) => b.contains(c));
  if (want !== b.contains("lock")) b.toggle("lock", want);
}
on("layer:open", syncLock); on("layer:close", syncLock);
// имя открытого слоя (конструктор, заказ, поиск…) core.js ставит при открытии — при смене языка переводим заново
on("lang", () => { for (const l of layers) if (l.def.label) l.el.setAttribute("aria-label", l.def.label(l.el)); });

// ——— полноэкранные режимы (ТВ, печать QR, пульт): меню под ними недоступно ———
// Пока режим открыт, все прочие дети <body> — inert: Tab, скринридер и клик не уходят на скрытую страницу.
// Тост и плашка «офлайн» остаются живыми (их читает aria-live). Состояние считается целиком по классам body
// и корням режимов — переход пульт → ТВ (один открывается, другой закрывается) не путает счёт.
// Прежний inert элемента запоминаем и возвращаем как был.
const MODE_ROOT = { "tv-on": "tv", "qr-on": "qrPage", "sf-on": "staff" };
const MODE_KEEP = "#toast, #shNet, #gtr-sprite, script, style, link, template";
const modeRoots = () => Object.entries(MODE_ROOT).filter(([c]) => document.body.classList.contains(c)).map(([, id]) => document.getElementById(id)).filter((n) => n && n.parentElement === document.body);
function syncModes() {
  const roots = modeRoots();
  for (const n of document.body.children) {
    const want = roots.length > 0 && !roots.includes(n) && !n.matches(MODE_KEEP);
    if (want && !("shInert" in n.dataset)) { n.dataset.shInert = n.inert ? "1" : "0"; n.inert = true; }
    else if (!want && "shInert" in n.dataset) { n.inert = n.dataset.shInert === "1"; delete n.dataset.shInert; }
  }
}
new MutationObserver(() => { syncLock(); syncModes(); }).observe(document.body, { attributes: true, attributeFilter: ["class"], childList: true });
// кольцо Tab внутри режима (или его открытого окна): с последней кнопки — на первую, без остановки на <body>
document.addEventListener("keydown", (e) => {
  if (e.key !== "Tab" || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
  const roots = modeRoots();
  if (!roots.length) return;
  // верхний режим — по z-index (ТВ над печатью QR над пультом); внутри — открытое окно пульта
  const root = roots.reduce((a, b) => ((parseInt(getComputedStyle(b).zIndex, 10) || 0) > (parseInt(getComputedStyle(a).zIndex, 10) || 0) ? b : a));
  const box = [...root.querySelectorAll('[role="dialog"][aria-modal="true"]')].filter((d) => !d.closest(".off, [inert]")).pop() || root;
  // [href] ловит и <use href> внутри значков — SVG-узлы не фокусируются, их пропускаем
  const f = [...box.querySelectorAll(FOCUSABLE)].filter((x) => !(x instanceof SVGElement) && x.getClientRects().length && !x.closest("[inert]") && getComputedStyle(x).visibility !== "hidden");
  const a = document.activeElement;
  if (!f.length) { e.preventDefault(); box.focus?.({ preventScroll: true }); return; }
  const first = f[0], last = f[f.length - 1];
  if (!box.contains(a)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
  else if (e.shiftKey && (a === first || a === box)) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
});

// ——— подписи, состояния, декор ———
// Кнопки системы GTR (.b, [data-lbl]) подписывает и переключает сам ui.js (aria-label + title, aria-pressed/aria-checked,
// aria-current у шагов) — здесь их не трогаем, иначе подпись без title и «нажатость» по классу .on спорили бы с ним.
const OWN = ".b, [data-lbl]";
const LABELS = [
  ["#lang", () => T("shLang"), true],
  ["#cartBtn", () => `${T("shCart")}: ${$("#cartN")?.textContent || 0}`, true],
  ["#dPrev", "shPrev", true], ["#dNext", "shNext", true],
  ["#mClose, #bClose, #shX, #dX", "shClose", true],
  ["#bBack", "shStepBack"], ["#mRange", "shZoom"], ["#tbl", "table"],
  ["#drawer .qty [data-a='-']", "shMinus"], ["#drawer .qty [data-a='+']", "shPlus"],
  [".srow .gram input[type=range]", (n) => `${n.closest(".srow")?.querySelector(".nm")?.textContent || ""} — ${T("shGrams")}`],
  ["#bBody > input[type=range]", "shTobacco"],
];
const HIDE = ".noise, .ticker, .bgfx, .palms, .macro .vign, .macro .reticle, .card .add, .s3 canvas.teaser, .builder-banner canvas, .b-prev canvas";
function refresh() {
  for (const [sel, k, force] of LABELS) {
    for (const n of document.querySelectorAll(sel)) {
      if (n.matches(OWN)) continue;
      if (n.hasAttribute("aria-label") && !force && !n.dataset.shl) continue;
      n.setAttribute("aria-label", typeof k === "function" ? k(n) : T(k));
      n.dataset.shl = "1";
    }
  }
  document.querySelectorAll(HIDE).forEach((n) => n.setAttribute("aria-hidden", "true"));
  // переключатели: aria-pressed; шаги и разделы — aria-current
  // (только старая разметка: у радиокнопок и тумблеров GTR своё aria-checked, у их шагов — свой aria-current)
  const legacy = (sel) => [...document.querySelectorAll(sel)].filter((b) => !b.matches(`${OWN}, [role=radio], [role=switch], [role=tab], [aria-checked]`));
  legacy("button.opt, .chips > button.chip, .lamps button, .d-seg button").forEach((b) => b.setAttribute("aria-pressed", String(b.classList.contains("on"))));
  legacy("button.stp").forEach((b) => (b.classList.contains("on") ? b.setAttribute("aria-current", "step") : b.removeAttribute("aria-current")));
  legacy("#cats .cat").forEach((b) => (b.classList.contains("on") ? b.setAttribute("aria-current", "location") : b.removeAttribute("aria-current")));
  // дек-карусель: неактивные слайды вне табуляции и чтения
  const deck = $("#deck"), slides = [...document.querySelectorAll("#slides > .slide")];
  if (deck && slides.length) {
    deck.setAttribute("role", "region"); deck.setAttribute("aria-roledescription", "carousel"); deck.setAttribute("aria-label", T("shDeck"));
    const cur = (parseInt($("#dIdx")?.textContent, 10) || 1) - 1;
    slides.forEach((s, i) => {
      s.setAttribute("role", "group"); s.setAttribute("aria-roledescription", "slide");
      s.setAttribute("aria-label", T("shSlide").replace("{i}", i + 1).replace("{n}", slides.length));
      s.inert = i !== cur;
    });
  }
}
let refreshT = 0;
const soon = () => { clearTimeout(refreshT); refreshT = setTimeout(refresh, 60); };
new MutationObserver(soon).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
on("lang", soon); on("cart:changed", soon); on("layer:open", soon);

// ссылка «к меню» (первая по Tab; срезанная красная кнопка-значок, имя — в aria-label/title) и заголовок для скринридеров
function mountSkip() {
  if (!$(".sh-skip")) {
    const a = el("a", { class: "b b-ic b-primary sh-skip", href: "#menu" });
    a.innerHTML = ic("menu");
    a.addEventListener("click", (e) => { e.preventDefault(); const m = $("#menu"); m.setAttribute("tabindex", "-1"); m.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth" }); m.focus({ preventScroll: true }); });
    document.body.prepend(a);
    setLabel(a, "skipToMenu"); // ui.js переводит при смене языка
  }
  if (!$("#shH1")) $("#top")?.prepend(el("h1", { id: "shH1", class: "sh-sr" }));
  $("#shH1").textContent = T("shH1");
}
on("lang", mountSkip);

// ——— клавиатура: стрелки внутри групп кнопок, фокус переживает перерисовку ———
const ROVE = ".opts, .chips, .steps, .lamps, #cats, .r-actions, [role=tablist], [role=radiogroup]";
let kbd = false, keep = null;
addEventListener("keydown", (e) => { if (e.key === "Tab" || e.key.startsWith("Arrow") || e.key === "Enter" || e.key === " ") kbd = true; }, true);
addEventListener("pointerdown", () => (kbd = false), true);
document.addEventListener("keydown", (e) => {
  if (!/^Arrow(Left|Right|Up|Down)$/.test(e.key) || e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
  const a = document.activeElement;
  const box = a && a.tagName === "BUTTON" && a.closest(ROVE);
  if (!box || box.closest(".dq")) return;
  const items = [...box.querySelectorAll("button:not([disabled])")].filter((b) => b.closest(ROVE) === box && b.getClientRects().length);
  if (items.length < 2) return;
  let next;
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    const i = items.indexOf(a), d = e.key === "ArrowRight" ? 1 : -1;
    next = items[(i + d + items.length) % items.length];
  } else {
    // вверх/вниз — ближайшая кнопка в соседнем ряду сетки
    const r = a.getBoundingClientRect(), cx = r.left + r.width / 2, down = e.key === "ArrowDown";
    let best = Infinity;
    for (const b of items) {
      const q = b.getBoundingClientRect(), dy = q.top + q.height / 2 - (r.top + r.height / 2);
      if (down ? dy <= r.height / 2 : dy >= -r.height / 2) continue;
      const score = Math.abs(dy) + Math.abs(q.left + q.width / 2 - cx) * 2;
      if (score < best) { best = score; next = b; }
    }
  }
  if (next) { e.preventDefault(); next.focus(); }
});
const sigOf = (t, root) => {
  const ds = t.dataset, k = ["s", "w", "l", "a", "i", "cat", "id"].find((x) => ds[x] != null);
  const sel = t.tagName.toLowerCase() + (t.classList[0] ? "." + CSS.escape(t.classList[0]) : "") + (k ? `[data-${k}="${CSS.escape(ds[k])}"]` : "");
  return { root, sel, i: [...root.querySelectorAll(sel)].indexOf(t) };
};
document.addEventListener("focusin", (e) => { const L = topLayer(); if (L && L.el.contains(e.target) && e.target !== L.el) keep = sigOf(e.target, L.el); });
new MutationObserver(() => {
  const a = document.activeElement;
  if (!kbd || !keep || (a && a !== document.body && a.isConnected) || !keep.root.isConnected || !layers.some((l) => l.el === keep.root)) return;
  const all = keep.root.querySelectorAll(keep.sel);
  const t = all[Math.max(0, Math.min(keep.i, all.length - 1))];
  if (t) t.focus();
}).observe(document.body, { childList: true, subtree: true });

// ——— сцена скрутки: адаптивная плотность пикселей ———
// Стартуем в бюджете пикселей; если кадров меньше ~48 в секунду — снижаем dpr (до 1),
// выученный предел живёт до конца визита — следующая скрутка сразу идёт в нём.
let learned = 0, sampScene = null, sampRaf = 0;
function setCap(scene, cap) {
  scene.dprCap = cap;
  scene.resize();
  try { scene.draw(); } catch {} // без пустого кадра после смены размера
}
on("roll:phase", ({ scene }) => {
  if (!scene || scene === sampScene || scene.dead) return;
  sampScene = scene;
  cancelAnimationFrame(sampRaf);
  const r = scene.c.getBoundingClientRect();
  const start = learned || canvasDpr(r.width, r.height, { budget: 1.1e6 });
  if (!scene.dprCap || scene.dprCap > start) setCap(scene, start);
  let n = 0, t0 = 0, warm = true;
  const stage = $("#stage");
  const f = (t) => {
    if (scene.dead || sampScene !== scene || !stage.classList.contains("on")) { sampRaf = 0; return; }
    if (!t0) t0 = t;
    n++;
    if (t - t0 >= 1000) {
      const fps = (n * 1000) / (t - t0);
      n = 0; t0 = t;
      if (warm) warm = false; // первая секунда — подготовка сцены, не считаем
      // цена кадра ~ квадрату dpr: шаг сразу на нужную величину, но не меньше 15%
      else if (fps < 48 && scene.dprCap > 1.01) { learned = Math.max(1, scene.dprCap * Math.min(0.85, Math.sqrt(fps / 56))); setCap(scene, learned); }
      else if (fps >= 48 && scene.dprCap <= 1.01) { sampRaf = 0; return; } // дальше снижать некуда / не нужно
    }
    sampRaf = requestAnimationFrame(f);
  };
  sampRaf = requestAnimationFrame(f);
});

// ——— офлайн: сервис-воркер и прогрев кэша ———
function assetUrls() {
  const own = (u) => { try { const x = new URL(u, location.href); return x.origin === location.origin && /^\/(stone|fonts)\//.test(x.pathname) && !x.pathname.startsWith("/stone/__") ? x.pathname + (x.pathname.startsWith("/stone/img/") ? "" : x.search) : null; } catch { return null; } };
  const set = new Set(["/stone/", "/stone/manifest.webmanifest"]);
  for (const e of performance.getEntriesByType("resource")) { const u = own(e.name); if (u) set.add(u); }
  // карточки меню — целиком офлайн; на медленной сети / экономии трафика — только шишки (фото товаров ~1.4 МБ)
  const c = navigator.connection, slow = !!c && (c.saveData || /(^|-)2g|3g/.test(c.effectiveType || ""));
  for (const it of slow ? STRAINS : [...STRAINS, ...PRODUCTS]) if (it.photo) set.add(it.photo);
  return [...set];
}
if ("serviceWorker" in navigator && window.isSecureContext) {
  // stone.bangtaostyle.com: меню на корне (QR → /?t=N) — нужна область «/», иначе вход по QR без офлайна.
  // Сервер разрешает её заголовком Service-Worker-Allowed; нет заголовка — остаёмся на /stone/.
  const reg = (scope) => navigator.serviceWorker.register("/stone/sw.js", { scope });
  const atRoot = location.pathname === "/" || location.pathname === "/index.html";
  const go = () => (atRoot ? reg("/").catch(() => reg("/stone/")) : reg("/stone/")).then(() => navigator.serviceWorker.ready).then((reg) => {
    setTimeout(() => reg.active && reg.active.postMessage({ type: "warm", urls: assetUrls() }), 2500);
  }).catch(() => {});
  if (document.readyState === "complete") go(); else addEventListener("load", go, { once: true });
}
// плашка «офлайн»
function net() {
  let b = $("#shNet");
  if (!b) { b = el("div", { id: "shNet", class: "sh-net", role: "status" }); document.body.append(b); }
  const off = navigator.onLine === false;
  b.innerHTML = off ? `${ic("offline")}<span>${T("shOffline")}</span><small>· ${T("shOfflineS")}</small>` : "";
  b.classList.toggle("on", off);
}
addEventListener("online", net); addEventListener("offline", net); on("lang", net);

onReady(() => { mountSkip(); net(); refresh(); });
