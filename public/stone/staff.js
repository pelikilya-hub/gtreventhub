// #staff — пульт бара: PIN-вход, цены, наличие, «хит недели», экспорт/импорт правок.
// Правки пишет overrides.js (localStorage stone.overrides) — только на этом устройстве.
// PIN хранится хэшем (SHA-256 с солью) в stone.staffPin, по умолчанию 4200.
// После закрытия пульта меню и герой пересобираются с новыми ценами.
import { CATS, COMMUNITY } from "./data.js";
import { lang, T, $, el, baht, buzz, toast, extendLang, on, onReady } from "./core.js";
import { budThumb } from "./bud.js";
import { productArt } from "./art.js";
import { ALL, BASE, byId, loadOv, saveOv, normalize, refreshMenu } from "./overrides.js";

extendLang({
  ru: {
    sfK: "STAFF ONLY · ПУЛЬТ БАРА", sfGateT: ["Пульт", "бара"], sfGateS: "Введите PIN персонала", sfWrong: "Неверный PIN", sfWait: "Слишком много попыток — подождите {s} с",
    sfTitle: "Пульт бара", sfSub: "Цены · наличие · хит недели",
    sfDevice: "Правки хранятся только на этом устройстве, в браузере. Гости на своих телефонах видят цены из основного меню. Для ТВ или второго планшета: экспорт → импорт JSON.",
    sfDefPin: "Стоит PIN по умолчанию — смените его внизу, в разделе «Доступ».",
    sfSearch: "Поиск по названию…", sfAll: "Все", sfSoldF: "Sold out", sfEditF: "Изменено",
    sfStats: "{n} поз. · {e} изменено · {s} нет в наличии", sfNoRes: "Ничего не нашли — попробуйте иначе",
    sfStock: "В наличии", sfOut: "Нет", sfHit: "Хит недели", sfWas: "было {p}", sfUndo: "Вернуть как было", sfPerG: "/г",
    sfHitNone: "Хит недели не выбран — на главном слайде Wedding Cake. Нажмите ★ у сорта.", sfHitNow: "Хит недели — {n}: на главном слайде и первым на ТВ",
    sfSaved: "Сохранено", sfData: "Данные", sfAccess: "Доступ и экраны",
    sfExport: "Экспорт JSON", sfExportS: "Скачать файл с правками", sfCopy: "Копировать", sfCopied: "JSON скопирован",
    sfImport: "Импорт JSON", sfImportS: "Перенести правки с другого устройства", sfImportPh: "Вставьте JSON сюда — или выберите файл", sfFile: "Выбрать файл", sfImportGo: "Заменить правки",
    sfImported: "Импортировано правок: {n}", sfSkipped: " · пропущено неизвестных: {n}", sfBad: "Не похоже на файл правок Stone Shop", sfImportQ: "Текущие правки ({n}) будут заменены.",
    sfReset: "Сбросить всё", sfResetS: "Цены, наличие и хит — как в меню", sfResetQ: "Сбросить все цены, наличие и хит недели к меню по умолчанию?", sfResetDone: "Правки сброшены", sfYes: "Да, сбросить", sfNo: "Отмена",
    sfPin: "Сменить PIN", sfPinS: "4 цифры, хранится хэшем", sfPinOld: "Текущий PIN", sfPinNew: "Новый PIN", sfPinRep: "Ещё раз", sfPinSave: "Сохранить PIN",
    sfPinOk: "PIN изменён", sfPinBadOld: "Текущий PIN неверный", sfPinMis: "Новый PIN не совпадает", sfPinFmt: "Нужно ровно 4 цифры",
    sfLock: "Блок", sfTv: "ТВ-режим", sfTvS: "Слайды для экрана в баре", sfQr: "QR на столы", sfQrS: "Печать карточек A6",
    sfNote: "PIN отсекает случайных гостей. Сбросить его можно, очистив данные сайта в браузере.",
  },
  en: {
    sfK: "STAFF ONLY · BAR CONSOLE", sfGateT: ["Bar", "console"], sfGateS: "Enter the staff PIN", sfWrong: "Wrong PIN", sfWait: "Too many tries — wait {s}s",
    sfTitle: "Bar console", sfSub: "Prices · stock · hit of the week",
    sfDevice: "Changes live only on this device, in this browser. Guests on their own phones see the default menu prices. For the TV or a second tablet: export → import JSON.",
    sfDefPin: "You’re on the default PIN — change it below, under “Access”.",
    sfSearch: "Search by name…", sfAll: "All", sfSoldF: "Sold out", sfEditF: "Edited",
    sfStats: "{n} items · {e} edited · {s} out of stock", sfNoRes: "Nothing found — try another word",
    sfStock: "In stock", sfOut: "Out", sfHit: "Hit of the week", sfWas: "was {p}", sfUndo: "Revert", sfPerG: "/g",
    sfHitNone: "No hit of the week — the hero shows Wedding Cake. Tap ★ on a strain.", sfHitNow: "Hit of the week — {n}: on the hero slide and first on the TV",
    sfSaved: "Saved", sfData: "Data", sfAccess: "Access & screens",
    sfExport: "Export JSON", sfExportS: "Download a file with your changes", sfCopy: "Copy", sfCopied: "JSON copied",
    sfImport: "Import JSON", sfImportS: "Bring changes from another device", sfImportPh: "Paste JSON here — or pick a file", sfFile: "Pick a file", sfImportGo: "Replace changes",
    sfImported: "Changes imported: {n}", sfSkipped: " · unknown skipped: {n}", sfBad: "That doesn’t look like a Stone Shop changes file", sfImportQ: "Your current changes ({n}) will be replaced.",
    sfReset: "Reset all", sfResetS: "Prices, stock and hit back to the menu", sfResetQ: "Reset all prices, stock and the hit of the week to the default menu?", sfResetDone: "Changes reset", sfYes: "Yes, reset", sfNo: "Cancel",
    sfPin: "Change PIN", sfPinS: "4 digits, stored hashed", sfPinOld: "Current PIN", sfPinNew: "New PIN", sfPinRep: "Repeat", sfPinSave: "Save PIN",
    sfPinOk: "PIN changed", sfPinBadOld: "Current PIN is wrong", sfPinMis: "New PINs don’t match", sfPinFmt: "Exactly 4 digits",
    sfLock: "Lock", sfTv: "TV mode", sfTvS: "Slides for the bar screen", sfQr: "Table QR", sfQrS: "Print A6 cards",
    sfNote: "The PIN keeps curious guests out. To reset it, clear this site’s data in the browser.",
  },
});

const fmt = (s, o) => String(s).replace(/\{(\w+)\}/g, (_, k) => o[k] ?? "");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const catOf = (it) => (it.bud ? "flower" : it.cat);

// ——— SHA-256 (синхронный: crypto.subtle нет на http-адресах в локальной сети) ———
const K = [], H0 = [];
for (let n = 2, c = 0; c < 64; n++) {
  let p = true;
  for (let d = 2; d * d <= n; d++) if (n % d === 0) { p = false; break; }
  if (!p) continue;
  if (c < 8) H0[c] = (n ** 0.5 * 2 ** 32) | 0;
  K[c++] = (n ** (1 / 3) * 2 ** 32) | 0;
}
function sha256(str) {
  const b = new TextEncoder().encode(str), l = b.length;
  const n = (((l + 8) >> 6) + 1) << 4, w = new Int32Array(n);
  for (let i = 0; i < l; i++) w[i >> 2] |= b[i] << (24 - (i & 3) * 8);
  w[l >> 2] |= 0x80 << (24 - (l & 3) * 8);
  w[n - 1] = l * 8;
  const h = H0.slice(), W = new Int32Array(64);
  const r = (x, k) => (x >>> k) | (x << (32 - k));
  for (let j = 0; j < n; j += 16) {
    for (let i = 0; i < 64; i++) {
      if (i < 16) W[i] = w[j + i];
      else { const a = W[i - 15], c = W[i - 2]; W[i] = (W[i - 16] + (r(a, 7) ^ r(a, 18) ^ (a >>> 3)) + W[i - 7] + (r(c, 17) ^ r(c, 19) ^ (c >>> 10))) | 0; }
    }
    let [A, B, C, D, E, F, G, H] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (H + (r(E, 6) ^ r(E, 11) ^ r(E, 25)) + ((E & F) ^ (~E & G)) + K[i] + W[i]) | 0;
      const t2 = ((r(A, 2) ^ r(A, 13) ^ r(A, 22)) + ((A & B) ^ (A & C) ^ (B & C))) | 0;
      H = G; G = F; F = E; E = (D + t1) | 0; D = C; C = B; B = A; A = (t1 + t2) | 0;
    }
    [A, B, C, D, E, F, G, H].forEach((v, i) => (h[i] = (h[i] + v) | 0));
  }
  return h.map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
}

// ——— PIN ———
const PIN_KEY = "stone.staffPin", TRY_KEY = "stone.staffTries", SES_KEY = "stone.staffUntil";
const pinHash = (pin) => sha256(`stone-shop|pin|${pin}`);
const DEF_HASH = pinHash("4200");
const storedHash = () => localStorage.getItem(PIN_KEY) || DEF_HASH;
const isDefaultPin = () => storedHash() === DEF_HASH;
const sesOk = () => Number(sessionStorage.getItem(SES_KEY) || 0) > Date.now();
const tries = () => { try { return { n: 0, until: 0, ...JSON.parse(localStorage.getItem(TRY_KEY) || "{}") }; } catch { return { n: 0, until: 0 }; } };

// ——— состояние ———
let root = null, ov = loadOv(), dirty = false;
const ui = { q: "", f: "all" };
let entered = "";
let waitT = 0;

function open() {
  if (!root) {
    root = el("div", { class: "sf", id: "staff", role: "dialog", "aria-modal": "true" });
    document.body.appendChild(root);
  }
  // Esc закрывает пульт, где бы ни был фокус (клик по фону уводит его на body); открытое окно пульта закрывается первым
  document.removeEventListener("keydown", escKey);
  document.addEventListener("keydown", escKey);
  document.body.classList.add("sf-on", "lock");
  sesOk() ? renderApp() : renderGate();
}
function escKey(e) { if (e.key === "Escape" && root && !e.defaultPrevented && !$(".sf-modal", root)) leave(); }
function close() {
  if (!root) return;
  document.removeEventListener("keydown", escKey);
  hdObs?.disconnect(); hdObs = null;
  root.remove(); root = null;
  clearTimeout(waitT);
  document.removeEventListener("keydown", gateKeys);
  document.body.classList.remove("sf-on");
  if (!document.querySelector(".sheet.on, .drawer.on, .builder.on")) document.body.classList.remove("lock");
  if (dirty) { dirty = false; refreshMenu(); }
}
function leave() { history.replaceState(history.state, "", location.pathname + location.search); close(); }

// ——— PIN-вход ———
function renderGate() {
  hdObs?.disconnect(); hdObs = null;
  entered = "";
  root.innerHTML = `<div class="sf-gate">
    <button class="pill sf-gx" aria-label="close">✕</button>
    <div class="sf-gate-in">
      <div class="kicker">${esc(T("sfK"))}</div>
      <div class="sf-gate-t"><span>${esc(T("sfGateT")[0])}</span><br><span class="o">${esc(T("sfGateT")[1])}</span></div>
      <p class="sf-gate-s">${esc(T("sfGateS"))}</p>
      <div class="sf-dots" aria-live="polite">${"<i></i>".repeat(4)}</div>
      <div class="sf-msg" role="status"></div>
      <div class="sf-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, "", 0, "⌫"].map((k) => k === "" ? "<span></span>" : `<button data-k="${k}" aria-label="${k === "⌫" ? "backspace" : k}">${k}</button>`).join("")}</div>
    </div>
  </div>`;
  $(".sf-gx", root).onclick = leave;
  root.querySelectorAll("[data-k]").forEach((b) => (b.onclick = () => press(b.dataset.k)));
  document.removeEventListener("keydown", gateKeys);
  document.addEventListener("keydown", gateKeys);
  paintGate();
}
function gateKeys(e) {
  if (!root || !$(".sf-gate", root)) return document.removeEventListener("keydown", gateKeys);
  if (/^\d$/.test(e.key)) press(e.key);
  else if (e.key === "Backspace") press("⌫");
}
function paintGate(err) {
  if (!root) return;
  const t = tries(), left = Math.ceil((t.until - Date.now()) / 1000);
  const gate = $(".sf-gate", root);
  if (!gate) return;
  gate.classList.toggle("wait", left > 0);
  root.querySelectorAll(".sf-dots i").forEach((d, i) => d.classList.toggle("on", i < entered.length));
  const m = $(".sf-msg", root);
  m.textContent = left > 0 ? fmt(T("sfWait"), { s: left }) : err || "";
  clearTimeout(waitT);
  if (left > 0) waitT = setTimeout(() => paintGate(), 1000);
}
function press(k) {
  if (tries().until > Date.now()) { buzz(30); return; }
  if (k === "⌫") entered = entered.slice(0, -1);
  else if (entered.length < 4) entered += k;
  buzz(6);
  paintGate();
  if (entered.length === 4) setTimeout(check, 120);
}
function check() {
  if (!root) return;
  const ok = pinHash(entered) === storedHash();
  if (ok) {
    localStorage.removeItem(TRY_KEY);
    sessionStorage.setItem(SES_KEY, String(Date.now() + 4 * 3600e3));
    document.removeEventListener("keydown", gateKeys);
    $(".sf-gate", root).classList.add("ok");
    buzz([10, 40, 10]);
    setTimeout(() => root && renderApp(), 380);
    return;
  }
  const t = tries();
  t.n += 1;
  if (t.n % 5 === 0) t.until = Date.now() + (t.n >= 10 ? 300e3 : 30e3);
  localStorage.setItem(TRY_KEY, JSON.stringify(t));
  entered = "";
  const d = $(".sf-dots", root);
  d.classList.remove("bad"); void d.offsetWidth; d.classList.add("bad");
  buzz([40, 30, 40]);
  paintGate(T("sfWrong"));
}

// ——— пульт ———
function thumb(it) {
  if (it.photo) return `<img src="${esc(it.photo)}" alt="" loading="lazy" decoding="async">`;
  return `<canvas data-th="${esc(it.id)}" width="96" height="96"></canvas>`;
}
function paintThumbs(scope) {
  scope.querySelectorAll("canvas[data-th]").forEach((c) => {
    const it = byId(c.dataset.th);
    if (!it) return;
    const src = it.bud ? budThumb(it, 96) : productArt(it, 96);
    c.getContext("2d").drawImage(src, 0, 0, 96, 96);
    c.removeAttribute("data-th");
  });
}
const edited = (id) => !!ov.items[id];
const isOut = (it) => it.stock === false;

let hdObs = null;
function renderApp() {
  ov = loadOv();
  root.innerHTML = `<div class="sf-app">
    <header class="sf-h">
      <div class="sf-ht"><div class="kicker">${esc(T("sfK"))}</div><h2>${esc(T("sfTitle"))}</h2><small>${esc(T("sfSub"))}</small></div>
      <span class="sf-saved mono" aria-live="polite"></span>
      <button class="pill sf-lock">🔒 ${esc(T("sfLock"))}</button>
      <button class="pill sf-x" aria-label="close">✕</button>
    </header>
    <div class="sf-note"><b>📱</b><span>${esc(T("sfDevice"))}</span></div>
    ${isDefaultPin() ? `<div class="sf-note warn"><b>⚠️</b><span>${esc(T("sfDefPin"))}</span></div>` : ""}
    <div class="sf-hitbar"></div>
    <div class="sf-tools">
      <label class="sf-search"><span>⌕</span><input type="search" placeholder="${esc(T("sfSearch"))}" value="${esc(ui.q)}" autocomplete="off" spellcheck="false"></label>
      <div class="sf-chips"></div>
    </div>
    <div class="sf-stats mono"></div>
    <div class="sf-list"></div>
    <section class="sf-data"></section>
  </div>`;
  // поиск липнет прямо под шапкой — её высота зависит от ширины и языка
  const hd = $(".sf-h", root);
  hdObs?.disconnect();
  hdObs = new ResizeObserver(() => root && root.style.setProperty("--sfh", `${hd.offsetHeight}px`));
  hdObs.observe(hd);
  $(".sf-x", root).onclick = leave;
  $(".sf-lock", root).onclick = () => { sessionStorage.removeItem(SES_KEY); if (dirty) { dirty = false; refreshMenu(); } renderGate(); };
  const inp = $(".sf-search input", root);
  inp.oninput = () => { ui.q = inp.value; renderList(); };
  renderChips();
  renderList();
  renderData();
  paintHit();
}

function renderChips() {
  const chips = [["all", T("sfAll")], ...CATS.map((c) => [c.id, `${c.e} ${c[lang]}`]), ["sold", `⛔ ${T("sfSoldF")}`], ["edit", `✎ ${T("sfEditF")}`]];
  const box = $(".sf-chips", root);
  box.innerHTML = chips.map(([k, n]) => `<button class="chip${ui.f === k ? " on" : ""}" data-f="${k}">${esc(n)}</button>`).join("");
  box.querySelectorAll("[data-f]").forEach((b) => (b.onclick = () => { ui.f = b.dataset.f; renderChips(); renderList(); buzz(5); }));
}

function matches(it) {
  const q = ui.q.trim().toLowerCase();
  if (q && !(`${it.name} ${it.id}`.toLowerCase().includes(q))) return false;
  if (ui.f === "sold") return isOut(it);
  if (ui.f === "edit") return edited(it.id) || it.hit;
  if (ui.f !== "all") return catOf(it) === ui.f;
  return true;
}

function rowHTML(it) {
  const b = BASE[it.id];
  const unit = it.bud || it.unit ? T("sfPerG") : "";
  const sub = it.bud ? `${T(it.type)} · ${T("thc")} ${it.thc}%${COMMUNITY[it.id] ? ` · ★ ${COMMUNITY[it.id].rating.toFixed(1)}` : ""}` : (CATS.find((c) => c.id === it.cat)?.[lang] || "");
  const pChanged = it.price !== b.price;
  return `<div class="sf-row${edited(it.id) ? " mod" : ""}${isOut(it) ? " out" : ""}${it.hit ? " hit" : ""}" data-id="${esc(it.id)}">
    <div class="sf-th">${thumb(it)}${it.hit ? `<i class="sf-crown">★</i>` : ""}</div>
    <div class="sf-nm"><b>${esc(it.name)}</b><small>${esc(sub)}</small></div>
    <label class="sf-pr"><input type="number" inputmode="numeric" min="1" max="1000000" step="10" value="${it.price}" aria-label="${esc(it.name)} — price"><span>฿${esc(unit)}</span>
      <small class="sf-was">${pChanged ? esc(fmt(T("sfWas"), { p: baht(b.price) })) : ""}</small></label>
    <button class="sf-sw${isOut(it) ? "" : " on"}" role="switch" aria-checked="${!isOut(it)}" aria-label="${esc(T("sfStock"))}"><i></i><span>${esc(isOut(it) ? T("sfOut") : T("sfStock"))}</span></button>
    ${it.bud ? `<button class="sf-star${it.hit ? " on" : ""}" aria-pressed="${!!it.hit}" title="${esc(T("sfHit"))}" aria-label="${esc(T("sfHit"))}">★</button>` : `<span class="sf-star-sp"></span>`}
    <button class="sf-undo" title="${esc(T("sfUndo"))}" aria-label="${esc(T("sfUndo"))}"${edited(it.id) ? "" : " disabled"}>↺</button>
  </div>`;
}

function renderList() {
  const L = $(".sf-list", root);
  if (!L) return;
  let html = "", shown = 0;
  for (const c of CATS) {
    const items = ALL.filter((it) => catOf(it) === c.id && matches(it));
    if (!items.length) continue;
    shown += items.length;
    html += `<div class="sf-cat"><span>${c.e} ${esc(c[lang])}</span><small>${String(items.length).padStart(2, "0")}</small></div>` + items.map(rowHTML).join("");
  }
  L.innerHTML = shown ? html : `<div class="sf-empty">🌙 ${esc(T("sfNoRes"))}</div>`;
  paintThumbs(L);
  L.querySelectorAll(".sf-row").forEach(bindRow);
  paintStats();
}

function paintStats() {
  const s = $(".sf-stats", root);
  if (s) s.textContent = fmt(T("sfStats"), { n: ALL.length, e: Object.keys(ov.items).length + (ov.hit ? 1 : 0), s: ALL.filter(isOut).length });
}
function paintHit() {
  const h = $(".sf-hitbar", root);
  if (!h) return;
  const it = byId(ov.hit);
  h.classList.toggle("on", !!it);
  h.innerHTML = it ? `<span class="sf-hb-ic">★</span><span>${esc(fmt(T("sfHitNow"), { n: it.name }))}</span>` : `<span class="sf-hb-ic">☆</span><span>${esc(T("sfHitNone"))}</span>`;
}

let savedT = 0, self = false;
function commit(msg) {
  self = true;
  try { ov = saveOv(ov); } finally { self = false; }
  dirty = true;
  const s = $(".sf-saved", root);
  if (s) { s.textContent = `✓ ${msg || T("sfSaved")}`; s.classList.remove("pop"); void s.offsetWidth; s.classList.add("pop"); clearTimeout(savedT); savedT = setTimeout(() => s.classList.remove("pop"), 1600); }
  paintStats();
}
function repaintRow(id) {
  const r = root && root.querySelector(`.sf-row[data-id="${CSS.escape(id)}"]`);
  if (!r) return;
  const n = el("div");
  n.innerHTML = rowHTML(byId(id));
  const fresh = n.firstElementChild;
  r.replaceWith(fresh);
  paintThumbs(fresh);
  bindRow(fresh);
}

function bindRow(r) {
  const id = r.dataset.id, it = byId(id);
  const inp = $(".sf-pr input", r);
  let t = 0;
  const apply = () => {
    clearTimeout(t);
    const v = Math.round(Number(inp.value));
    if (!Number.isFinite(v) || v <= 0 || v > 1e6) {
      inp.value = it.price;
      inp.classList.remove("bad"); void inp.offsetWidth; inp.classList.add("bad");
      return;
    }
    if (v === it.price) return;
    const x = { ...(ov.items[id] || {}) };
    if (v === BASE[id].price) delete x.price; else x.price = v;
    ov.items[id] = x;
    commit(`${it.name} · ${baht(v)}`);
    r.classList.toggle("mod", edited(id));
    $(".sf-was", r).textContent = v !== BASE[id].price ? fmt(T("sfWas"), { p: baht(BASE[id].price) }) : "";
    $(".sf-undo", r).disabled = !edited(id);
  };
  inp.oninput = () => { clearTimeout(t); t = setTimeout(apply, 700); };
  inp.onchange = apply;
  inp.onkeydown = (e) => { if (e.key === "Enter") { inp.blur(); apply(); } };
  $(".sf-sw", r).onclick = () => {
    const x = { ...(ov.items[id] || {}) };
    const next = it.stock === false; // станет в наличии?
    if (next === BASE[id].stock) delete x.stock; else x.stock = next;
    ov.items[id] = x;
    buzz(10);
    commit(`${it.name} · ${next ? T("sfStock") : "SOLD OUT"}`);
    repaintRow(id);
    if (ui.f === "sold" && next) setTimeout(renderList, 350);
  };
  const star = $(".sf-star", r);
  if (star) star.onclick = () => {
    const prev = ov.hit;
    ov.hit = ov.hit === id ? null : id;
    buzz(14);
    commit(ov.hit ? `★ ${it.name}` : undefined);
    repaintRow(id);
    if (prev && prev !== id) repaintRow(prev);
    paintHit();
  };
  $(".sf-undo", r).onclick = () => {
    delete ov.items[id];
    commit(`↺ ${it.name}`);
    repaintRow(id);
  };
}

// ——— данные и доступ ———
function renderData() {
  const D = $(".sf-data", root);
  D.innerHTML = `<h3>${esc(T("sfData"))}</h3>
    <div class="sf-tiles">
      <button class="sf-tile" data-a="export"><b>⬇</b><span>${esc(T("sfExport"))}<small>${esc(T("sfExportS"))}</small></span></button>
      <button class="sf-tile" data-a="import"><b>⬆</b><span>${esc(T("sfImport"))}<small>${esc(T("sfImportS"))}</small></span></button>
      <button class="sf-tile danger" data-a="reset"><b>↺</b><span>${esc(T("sfReset"))}<small>${esc(T("sfResetS"))}</small></span></button>
    </div>
    <h3>${esc(T("sfAccess"))}</h3>
    <div class="sf-tiles">
      <button class="sf-tile" data-a="pin"><b>🔑</b><span>${esc(T("sfPin"))}<small>${esc(T("sfPinS"))}</small></span></button>
      <a class="sf-tile" href="#tv"><b>📺</b><span>${esc(T("sfTv"))}<small>${esc(T("sfTvS"))}</small></span></a>
      <a class="sf-tile" href="#qr"><b>🖨</b><span>${esc(T("sfQr"))}<small>${esc(T("sfQrS"))}</small></span></a>
    </div>
    <p class="sf-fine">${esc(T("sfNote"))}</p>`;
  D.querySelectorAll("[data-a]").forEach((b) => (b.onclick = () => ({ export: doExport, import: doImport, reset: doReset, pin: doPin })[b.dataset.a]()));
  // ссылки на #tv / #qr: пульт закрывается, правки применяются
  D.querySelectorAll("a[href^='#']").forEach((a) => a.addEventListener("click", () => { if (dirty) { dirty = false; refreshMenu(); } }));
}

function modal(html, onReady) {
  const m = el("div", { class: "sf-modal" });
  m.innerHTML = `<div class="sf-mbox" role="dialog" aria-modal="true">${html}</div>`;
  root.appendChild(m);
  const shut = () => { m.classList.add("off"); setTimeout(() => m.remove(), 200); document.removeEventListener("keydown", esc_); };
  const esc_ = (e) => { if (e.key === "Escape") { e.stopPropagation(); shut(); } };
  document.addEventListener("keydown", esc_);
  m.addEventListener("click", (e) => { if (e.target === m) shut(); });
  m.querySelectorAll("[data-x]").forEach((b) => (b.onclick = shut));
  onReady && onReady(m, shut);
  return m;
}

function exportJSON() {
  const o = loadOv();
  return JSON.stringify({ app: "stone-shop", kind: "overrides", v: 1, at: o.at || Date.now(), hit: o.hit, items: o.items }, null, 2);
}
function doExport() {
  const txt = exportJSON();
  modal(`<h4>⬇ ${esc(T("sfExport"))}</h4><p>${esc(T("sfDevice"))}</p><textarea class="field sf-ta" readonly spellcheck="false">${esc(txt)}</textarea>
    <div class="sf-mact"><button class="btn" data-copy>📋 ${esc(T("sfCopy"))}</button><button class="btn lime" data-dl>⬇ .json</button><button class="pill" data-x>✕</button></div>`, (m) => {
    $("[data-dl]", m).onclick = () => {
      const a = el("a", { href: URL.createObjectURL(new Blob([txt], { type: "application/json" })), download: `stone-overrides-${new Date().toISOString().slice(0, 10)}.json` });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    };
    $("[data-copy]", m).onclick = async () => {
      const ta = $(".sf-ta", m);
      try { await navigator.clipboard.writeText(txt); } catch { ta.select(); document.execCommand("copy"); }
      toast(T("sfCopied"));
    };
  });
}
function doImport() {
  const cur = Object.keys(ov.items).length + (ov.hit ? 1 : 0);
  modal(`<h4>⬆ ${esc(T("sfImport"))}</h4><p>${esc(T("sfImportS"))}${cur ? ` · ${esc(fmt(T("sfImportQ"), { n: cur }))}` : ""}</p>
    <textarea class="field sf-ta" placeholder="${esc(T("sfImportPh"))}" spellcheck="false"></textarea><div class="sf-merr" role="alert"></div>
    <div class="sf-mact"><label class="btn sf-file">📁 ${esc(T("sfFile"))}<input type="file" accept="application/json,.json,text/plain" hidden></label><button class="btn lime" data-go>${esc(T("sfImportGo"))}</button><button class="pill" data-x>✕</button></div>`, (m, shut) => {
    const ta = $(".sf-ta", m), err = $(".sf-merr", m);
    $("input[type=file]", m).onchange = async (e) => { const f = e.target.files[0]; if (f) ta.value = await f.text(); };
    $("[data-go]", m).onclick = () => {
      let raw;
      try { raw = JSON.parse(ta.value); } catch { raw = null; }
      if (!raw || typeof raw !== "object" || (raw.kind && raw.kind !== "overrides") || (!raw.items && !raw.hit)) { err.textContent = T("sfBad"); buzz(30); return; }
      const n = normalize(raw);
      const got = Object.keys(n.items).length;
      const unknown = Object.keys(raw.items || {}).filter((id) => !BASE[id]).length;
      ov = n;
      commit();
      shut();
      renderApp();
      toast(fmt(T("sfImported"), { n: got + (n.hit ? 1 : 0) }) + (unknown ? fmt(T("sfSkipped"), { n: unknown }) : ""));
    };
  });
}
function doReset() {
  modal(`<h4>↺ ${esc(T("sfReset"))}</h4><p>${esc(T("sfResetQ"))}</p><div class="sf-mact"><button class="btn pink" data-yes>${esc(T("sfYes"))}</button><button class="btn" data-x>${esc(T("sfNo"))}</button></div>`, (m, shut) => {
    $("[data-yes]", m).onclick = () => { ov = normalize(null); commit(T("sfResetDone")); shut(); renderApp(); toast(T("sfResetDone")); };
  });
}
function doPin() {
  modal(`<h4>🔑 ${esc(T("sfPin"))}</h4><p>${esc(T("sfNote"))}</p>
    <form class="sf-pinf" autocomplete="off">
      <label>${esc(T("sfPinOld"))}<input class="field" type="password" inputmode="numeric" maxlength="4" pattern="\\d{4}" data-p="old"></label>
      <label>${esc(T("sfPinNew"))}<input class="field" type="password" inputmode="numeric" maxlength="4" pattern="\\d{4}" data-p="new"></label>
      <label>${esc(T("sfPinRep"))}<input class="field" type="password" inputmode="numeric" maxlength="4" pattern="\\d{4}" data-p="rep"></label>
      <div class="sf-merr" role="alert"></div>
      <div class="sf-mact"><button class="btn lime" type="submit">${esc(T("sfPinSave"))}</button><button class="pill" type="button" data-x>✕</button></div>
    </form>`, (m, shut) => {
    const v = (k) => $(`[data-p="${k}"]`, m).value.trim();
    const err = $(".sf-merr", m);
    $("[data-p=old]", m).focus();
    $("form", m).onsubmit = (e) => {
      e.preventDefault();
      if (pinHash(v("old")) !== storedHash()) { err.textContent = T("sfPinBadOld"); buzz(30); return; }
      if (!/^\d{4}$/.test(v("new"))) { err.textContent = T("sfPinFmt"); buzz(30); return; }
      if (v("new") !== v("rep")) { err.textContent = T("sfPinMis"); buzz(30); return; }
      localStorage.setItem(PIN_KEY, pinHash(v("new")));
      shut();
      toast(T("sfPinOk"));
      renderApp();
    };
  });
}

// ——— маршрут ———
function route(h = location.hash) { if (h === "#staff") open(); else close(); }
onReady(() => route());
on("route", route);
on("lang", () => { if (!root) return; $(".sf-gate", root) ? renderGate() : renderApp(); });
// правки пришли из другой вкладки — перерисовать список
on("overrides", () => { if (self || !root || !$(".sf-app", root)) return; ov = loadOv(); renderList(); paintHit(); });
