// #staff — пульт бара: PIN-вход, цены, наличие, «хит недели», экспорт/импорт правок.
// Правки пишет overrides.js (localStorage stone.overrides) — только на этом устройстве.
// PIN хранится хэшем (SHA-256 с солью) в stone.staffPin, по умолчанию 4200.
// После закрытия пульта меню и герой пересобираются с новыми ценами.
// Кнопки — срезанные иконки из ui.js (без слов; имя — в aria-label и title на языке интерфейса).
import { CATS, COMMUNITY, TYPE_IC } from "./data.js";
import { lang, T, $, el, baht, buzz, toast, extendLang, on, onReady } from "./core.js";
import { ib, ic, lbl, setLabel } from "./ui.js";
import { budThumb } from "./bud.js";
import { productArt } from "./art.js";
import { ALL, BASE, byId, loadOv, saveOv, normalize, refreshMenu } from "./overrides.js";

extendLang({
  ru: {
    sfK: "STAFF ONLY · ПУЛЬТ БАРА", sfGateT: ["Пульт", "бара"], sfGateS: "Введите PIN персонала", sfWrong: "Неверный PIN", sfWait: "Слишком много попыток — подождите {s} с",
    sfTitle: "Пульт бара", sfSub: "Цены · наличие · хит недели",
    sfDevice: "Правки хранятся только на этом устройстве, в браузере. Гости на своих телефонах видят цены из основного меню. Для ТВ или второго планшета: экспорт → импорт JSON.",
    sfDefPin: "Стоит PIN по умолчанию — смените его внизу, в разделе «Доступ».",
    sfSearch: "Поиск по названию…",
    sfStats: "{n} поз. · {e} изменено · {s} нет в наличии", sfNoRes: "Ничего не нашли — попробуйте иначе",
    sfStock: "В наличии", sfWas: "было {p}", sfPerG: "/г",
    sfHitNone: "Хит недели не выбран — на главном слайде Wedding Cake. Нажмите звезду у сорта.", sfHitNow: "Хит недели — {n}: на главном слайде и первым на ТВ",
    sfSaved: "Сохранено", sfData: "Данные", sfAccess: "Доступ и экраны",
    sfExport: "Экспорт JSON", sfCopied: "JSON скопирован",
    sfImport: "Импорт JSON", sfImportS: "Перенести правки с другого устройства", sfImportPh: "Вставьте JSON сюда — или выберите файл",
    sfImported: "Импортировано правок: {n}", sfSkipped: " · пропущено неизвестных: {n}", sfBad: "Не похоже на файл правок Stone Shop", sfImportQ: "Текущие правки ({n}) будут заменены.",
    sfReset: "Сбросить всё", sfResetQ: "Сбросить все цены, наличие и хит недели к меню по умолчанию?", sfResetDone: "Правки сброшены",
    sfPin: "Сменить PIN",
    sfPinOk: "PIN изменён", sfPinBadOld: "Текущий PIN неверный", sfPinMis: "Новый PIN не совпадает", sfPinFmt: "Нужно ровно 4 цифры",
    sfNote: "PIN отсекает случайных гостей. Сбросить его можно, очистив данные сайта в браузере.",
    "lbl.sfFilters": "Фильтры", "lbl.sfPad": "Цифры PIN", "lbl.sfSaved": "Сохранено: {m}",
    "lbl.sfFltAllN": "Все позиции · {n}", "lbl.sfFltCatN": "Только: {name} · {n}", "lbl.sfFltSoldN": "Нет в наличии · {n}", "lbl.sfFltEditN": "Изменённые · {n}",
  },
  en: {
    sfK: "STAFF ONLY · BAR CONSOLE", sfGateT: ["Bar", "console"], sfGateS: "Enter the staff PIN", sfWrong: "Wrong PIN", sfWait: "Too many tries — wait {s}s",
    sfTitle: "Bar console", sfSub: "Prices · stock · hit of the week",
    sfDevice: "Changes live only on this device, in this browser. Guests on their own phones see the default menu prices. For the TV or a second tablet: export → import JSON.",
    sfDefPin: "You’re on the default PIN — change it below, under “Access”.",
    sfSearch: "Search by name…",
    sfStats: "{n} items · {e} edited · {s} out of stock", sfNoRes: "Nothing found — try another word",
    sfStock: "In stock", sfWas: "was {p}", sfPerG: "/g",
    sfHitNone: "No hit of the week — the hero shows Wedding Cake. Tap the star on a strain.", sfHitNow: "Hit of the week — {n}: on the hero slide and first on the TV",
    sfSaved: "Saved", sfData: "Data", sfAccess: "Access & screens",
    sfExport: "Export JSON", sfCopied: "JSON copied",
    sfImport: "Import JSON", sfImportS: "Bring changes from another device", sfImportPh: "Paste JSON here — or pick a file",
    sfImported: "Changes imported: {n}", sfSkipped: " · unknown skipped: {n}", sfBad: "That doesn’t look like a Stone Shop changes file", sfImportQ: "Your current changes ({n}) will be replaced.",
    sfReset: "Reset all", sfResetQ: "Reset all prices, stock and the hit of the week to the default menu?", sfResetDone: "Changes reset",
    sfPin: "Change PIN",
    sfPinOk: "PIN changed", sfPinBadOld: "Current PIN is wrong", sfPinMis: "New PINs don’t match", sfPinFmt: "Exactly 4 digits",
    sfNote: "The PIN keeps curious guests out. To reset it, clear this site’s data in the browser.",
    "lbl.sfFilters": "Filters", "lbl.sfPad": "PIN digits", "lbl.sfSaved": "Saved: {m}",
    "lbl.sfFltAllN": "All items · {n}", "lbl.sfFltCatN": "Only: {name} · {n}", "lbl.sfFltSoldN": "Sold out · {n}", "lbl.sfFltEditN": "Edited · {n}",
  },
});

const fmt = (s, o) => String(s).replace(/\{(\w+)\}/g, (_, k) => o[k] ?? "");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const catOf = (it) => (it.bud ? "flower" : it.cat);
// «экспорт → импорт»: стрелка в тексте — значок GTR (скринридер слышит «→» из скрытой подписи)
const withArrows = (s) => esc(s).split("→").join(`${ic("arrow-right", "sf-arr")}<span class="sh-sr">→</span>`);
// перерисовка пульта (вход, язык) сбрасывает innerHTML — фокус не должен упасть на страницу под ним
const keepFocus = () => { if (root && !root.contains(document.activeElement)) root.focus({ preventScroll: true }); };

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
let root = null, ov = loadOv(), dirty = false, focusBack = null;
const ui = { q: "", f: "all" };
let entered = "";
let waitT = 0;

function open() {
  if (!root) {
    // фокус клавиатуры — в пульт (страница под ним inert, shell.js); после выхода вернём, где был
    focusBack = document.activeElement !== document.body ? document.activeElement : null;
    root = el("div", { class: "sf", id: "staff", role: "dialog", "aria-modal": "true", "aria-label": T("sfTitle"), tabindex: "-1" });
    document.body.appendChild(root);
    root.focus({ preventScroll: true });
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
  const b = focusBack; focusBack = null;
  // когда shell.js снимет inert со страницы; другой режим (ТВ, QR) уже забрал фокус — не трогаем
  setTimeout(() => { if (b && b.isConnected && !b.closest("[inert]") && (!document.activeElement || document.activeElement === document.body)) b.focus({ preventScroll: true }); }, 0);
}
function leave() { history.replaceState(history.state, "", location.pathname + location.search); close(); }

// ——— PIN-вход: цифры — числа на срезанных клавишах, стереть — значок ———
const KEYS = [1, 2, 3, 4, 5, 6, 7, 8, 9, "", 0, "del"];
function renderGate() {
  hdObs?.disconnect(); hdObs = null;
  entered = "";
  root.innerHTML = `<div class="sf-gate">
    ${ib({ ic: "close", label: "staffClose", cls: "b-ghost sf-gx" })}
    <div class="sf-gate-in">
      ${ic("lock", "sf-gate-ic")}
      <div class="kicker">${esc(T("sfK"))}</div>
      <div class="sf-gate-t"><span>${esc(T("sfGateT")[0])}</span><br><span class="o">${esc(T("sfGateT")[1])}</span></div>
      <p class="sf-gate-s">${esc(T("sfGateS"))}</p>
      <div class="sf-dots" aria-hidden="true">${"<i></i>".repeat(4)}</div>
      <div class="sf-msg" role="status" aria-live="polite"></div>
      <div class="sf-pad" role="group" aria-label="${esc(lbl("sfPad"))}">${KEYS.map((k) => k === "" ? "<span></span>"
        : k === "del" ? ib({ ic: "backspace", label: "backspace", cls: "b-ghost sf-key sf-del", attrs: { "data-k": "del" } })
        : ib({ num: String(k), label: "digit", vars: { n: k }, title: false, cls: "b-ghost sf-key", attrs: { "data-k": k, "data-tip": "off" } })).join("")}</div>
    </div>
  </div>`;
  $(".sf-gx", root).onclick = leave;
  root.querySelectorAll("[data-k]").forEach((b) => (b.onclick = () => press(b.dataset.k)));
  document.removeEventListener("keydown", gateKeys);
  document.addEventListener("keydown", gateKeys);
  paintGate();
  keepFocus();
}
function gateKeys(e) {
  if (!root || !$(".sf-gate", root)) return document.removeEventListener("keydown", gateKeys);
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (/^\d$/.test(e.key)) { e.preventDefault(); press(e.key); flash(e.key); }
  else if (e.key === "Backspace") { e.preventDefault(); press("del"); flash("del"); }
}
// клавиша с клавиатуры подсвечивает свою кнопку на панели — видно, что нажалось
function flash(k) {
  const b = root && $(`.sf-key[data-k="${k}"]`, root);
  if (!b) return;
  b.classList.add("is-active");
  setTimeout(() => b.classList.remove("is-active"), 120);
}
function paintGate(err) {
  if (!root) return;
  const t = tries(), left = Math.ceil((t.until - Date.now()) / 1000);
  const gate = $(".sf-gate", root);
  if (!gate) return;
  gate.classList.toggle("wait", left > 0);
  root.querySelectorAll(".sf-key").forEach((b) => (b.disabled = left > 0));
  root.querySelectorAll(".sf-dots i").forEach((d, i) => d.classList.toggle("on", i < entered.length));
  const m = $(".sf-msg", root);
  m.textContent = left > 0 ? fmt(T("sfWait"), { s: left }) : err || "";
  clearTimeout(waitT);
  if (left > 0) waitT = setTimeout(() => paintGate(), 1000);
}
function press(k) {
  if (tries().until > Date.now()) { buzz(30); return; }
  if (k === "del") entered = entered.slice(0, -1);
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
  root.setAttribute("aria-label", T("sfTitle"));
  root.innerHTML = `<div class="sf-app">
    <div class="sf-stick">
      <header class="sf-h">
        ${ib({ ic: "lock", label: "lock", cls: "b-ghost sf-lock" })}
        <div class="sf-ht"><h2>${esc(T("sfTitle"))}</h2><small class="mono">STAFF ONLY · ${esc(T("sfSub"))}</small></div>
        <span class="sf-saved mono" role="status" aria-live="polite"></span>
        ${ib({ ic: "close", label: "staffClose", cls: "b-ghost sf-x" })}
      </header>
    </div>
    <div class="sf-note b-frame">${ic("phone")}<span>${withArrows(T("sfDevice"))}</span></div>
    ${isDefaultPin() ? `<div class="sf-note warn b-frame">${ic("warning")}<span>${esc(T("sfDefPin"))}</span></div>` : ""}
    <div class="sf-hitbar b-frame"></div>
    <div class="sf-tools">
      <label class="b-field is-text sf-search" title="${esc(lbl("staffSearch"))}">${ic("search")}<input type="search" placeholder="${esc(T("sfSearch"))}" aria-label="${esc(lbl("staffSearch"))}" autocomplete="off" spellcheck="false"></label>
      <div class="sf-chips" role="toolbar" aria-label="${esc(lbl("sfFilters"))}"></div>
    </div>
    <div class="sf-stats mono"></div>
    <div class="sf-list"></div>
    <section class="sf-data"></section>
  </div>`;
  // фильтры липнут прямо под шапкой — её высота зависит от ширины и языка
  const hd = $(".sf-stick", root);
  hdObs?.disconnect();
  hdObs = new ResizeObserver(() => root && root.style.setProperty("--sfh", `${hd.offsetHeight}px`));
  hdObs.observe(hd);
  $(".sf-x", root).onclick = leave;
  $(".sf-lock", root).onclick = () => { sessionStorage.removeItem(SES_KEY); if (dirty) { dirty = false; refreshMenu(); } renderGate(); };
  const inp = $(".sf-search input", root);
  inp.value = ui.q; // свойством: текст персонала
  inp.oninput = () => { ui.q = inp.value; renderList(); };
  renderChips();
  renderList();
  renderData();
  paintHit();
  keepFocus();
}

// фильтры: значок + число позиций (имя — в aria-label/title)
function renderChips() {
  const box = root && $(".sf-chips", root);
  if (!box) return;
  const had = document.activeElement?.closest?.(".sf-chips [data-f]")?.dataset.f;
  const cnt = (f) => ALL.filter((it) => (f === "sold" ? isOut(it) : f === "edit" ? edited(it.id) || it.hit : catOf(it) === f)).length;
  const chip = (f, icon, label, vars) => ib({ ic: icon, label, vars, count: vars.n, cls: "b-chip", pressed: ui.f === f, attrs: { "data-f": f } });
  box.innerHTML = chip("all", "menu", "sfFltAllN", { n: ALL.length }) +
    CATS.map((c) => { const n = cnt(c.id); return n ? chip(c.id, c.ic, "sfFltCatN", { name: c[lang], n }) : ""; }).join("") +
    chip("sold", "sold-out", "sfFltSoldN", { n: cnt("sold") }) + chip("edit", "edit", "sfFltEditN", { n: cnt("edit") });
  box.querySelectorAll("[data-f]").forEach((b) => (b.onclick = () => { ui.f = b.dataset.f; renderChips(); renderList(); buzz(5); }));
  if (had) $(`[data-f="${had}"]`, box)?.focus({ preventScroll: true });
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
  const b = BASE[it.id], c = COMMUNITY[it.id];
  const unit = it.bud || it.unit ? T("sfPerG") : "";
  const cat = CATS.find((x) => x.id === catOf(it));
  const sub = it.bud
    ? `<span title="${esc(T(it.type))}">${ic(TYPE_IC[it.type])}${it.thc}%</span>${c ? `<span title="${esc(String(c.reviews))}">${ic("star", "is-filled sf-rt")}${c.rating.toFixed(1)}</span>` : ""}`
    : `<span>${ic(cat?.ic || "menu")}${esc(cat?.[lang] || "")}</span>`;
  const pChanged = it.price !== b.price, out = isOut(it);
  const star = it.bud ? ib({ ic: "star", icOn: "star", label: "hit", labelOn: "hitOn", pressed: !!it.hit, cls: "sf-star" }).replace('class="ic ic-on"', 'class="ic ic-on is-filled"') : `<span class="sf-star-sp"></span>`;
  return `<div class="sf-row b-frame${edited(it.id) ? " mod" : ""}${out ? " out" : ""}${it.hit ? " hit" : ""}" data-id="${esc(it.id)}">
    <div class="sf-th">${thumb(it)}${it.hit ? ic("star", "is-filled sf-crown") : ""}</div>
    <div class="sf-nm"><b>${esc(it.name)}</b><small class="mono">${sub}</small></div>
    <label class="b-field sf-pr" title="${esc(lbl("price", { name: it.name }))}"><input type="number" inputmode="numeric" min="1" max="1000000" step="10" value="${it.price}" aria-label="${esc(lbl("price", { name: it.name }))}"><span class="b-unit">฿${esc(unit)}</span></label>
    <div class="sf-ctl">
      <s class="sf-was mono" title="${pChanged ? esc(fmt(T("sfWas"), { p: baht(b.price) })) : ""}">${pChanged ? esc(baht(b.price)) : ""}</s>
      ${ib({ label: out ? "outStock" : "inStock", cls: "b-switch sf-sw", attrs: { role: "switch", "aria-checked": out ? "false" : "true" } })}
      ${star}
      ${ib({ ic: "undo", label: "revert", cls: "b-ghost sf-undo", disabled: !edited(it.id) })}
    </div>
  </div>`;
}

function renderList() {
  const L = root && $(".sf-list", root);
  if (!L) return;
  let html = "", shown = 0;
  for (const c of CATS) {
    const items = ALL.filter((it) => catOf(it) === c.id && matches(it));
    if (!items.length) continue;
    shown += items.length;
    html += `<div class="sf-cat">${ic(c.ic)}<span>${esc(c[lang])}</span><small>${String(items.length).padStart(2, "0")}</small></div>` + items.map(rowHTML).join("");
  }
  L.innerHTML = shown ? html : `<div class="sf-empty">${ic("empty")}<span>${esc(T("sfNoRes"))}</span></div>`;
  paintThumbs(L);
  L.querySelectorAll(".sf-row").forEach(bindRow);
  paintStats();
}

function paintStats() {
  const s = root && $(".sf-stats", root);
  if (s) s.textContent = fmt(T("sfStats"), { n: ALL.length, e: Object.keys(ov.items).length + (ov.hit ? 1 : 0), s: ALL.filter(isOut).length });
}
function paintHit() {
  const h = root && $(".sf-hitbar", root);
  if (!h) return;
  const it = byId(ov.hit);
  h.classList.toggle("on", !!it);
  h.innerHTML = it ? `${ic("star", "is-filled sf-hb-ic")}<span>${esc(fmt(T("sfHitNow"), { n: it.name }))}</span>` : `${ic("star-outline", "sf-hb-ic")}<span>${esc(T("sfHitNone"))}</span>`;
}

let savedT = 0, self = false;
function commit(msg) {
  self = true;
  try { ov = saveOv(ov); } finally { self = false; }
  dirty = true;
  const s = root && $(".sf-saved", root);
  if (s) {
    const m = msg || T("sfSaved");
    s.innerHTML = `${ic("check")}<span>${esc(m)}</span>`;
    s.title = lbl("sfSaved", { m });
    s.classList.remove("pop"); void s.offsetWidth; s.classList.add("pop");
    clearTimeout(savedT); savedT = setTimeout(() => s.classList.remove("pop"), 1800);
  }
  paintStats();
  renderChips();
}
function repaintRow(id) {
  const r = root && root.querySelector(`.sf-row[data-id="${CSS.escape(id)}"]`);
  if (!r) return;
  // перерисовка строки не должна терять фокус клавиатуры (тумблер, звезда, откат)
  const f = document.activeElement && r.contains(document.activeElement) ? [".sf-sw", ".sf-star", ".sf-undo", ".sf-pr input"].find((q) => document.activeElement.matches(q)) : null;
  const n = el("div");
  n.innerHTML = rowHTML(byId(id));
  const fresh = n.firstElementChild;
  r.replaceWith(fresh);
  paintThumbs(fresh);
  bindRow(fresh);
  if (f) { const t = $(f, fresh); (t && !t.disabled ? t : $(".sf-sw", fresh))?.focus({ preventScroll: true }); }
}

function bindRow(r) {
  const id = r.dataset.id, it = byId(id);
  const inp = $(".sf-pr input", r), field = $(".sf-pr", r);
  let t = 0;
  const apply = () => {
    clearTimeout(t);
    const v = Math.round(Number(inp.value));
    if (!Number.isFinite(v) || v <= 0 || v > 1e6) {
      inp.value = it.price;
      field.classList.remove("is-error"); void field.offsetWidth; field.classList.add("is-error");
      return;
    }
    field.classList.remove("is-error");
    if (v === it.price) return;
    const x = { ...(ov.items[id] || {}) };
    if (v === BASE[id].price) delete x.price; else x.price = v;
    ov.items[id] = x;
    commit(`${it.name} · ${baht(v)}`);
    r.classList.toggle("mod", edited(id));
    const was = $(".sf-was", r), changed = v !== BASE[id].price;
    was.textContent = changed ? baht(BASE[id].price) : "";
    was.title = changed ? fmt(T("sfWas"), { p: baht(BASE[id].price) }) : "";
    $(".sf-undo", r).disabled = !edited(id);
  };
  inp.oninput = () => { clearTimeout(t); t = setTimeout(apply, 700); };
  inp.onchange = apply;
  // Enter только снимает фокус: blur вызовет change → apply() один раз (второй вызов с уже откатанным
  // значением тут же снимал бы красную вспышку ошибки)
  inp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); inp.blur(); } };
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
    commit(ov.hit ? `${T("lbl.hit")}: ${it.name}` : undefined);
    repaintRow(id);
    if (prev && prev !== id) repaintRow(prev);
    paintHit();
  };
  $(".sf-undo", r).onclick = () => {
    delete ov.items[id];
    commit(`${lbl("revert")}: ${it.name}`);
    repaintRow(id);
  };
}

// ——— данные и доступ: плитки-значки, как в макете ———
function renderData() {
  const D = $(".sf-data", root);
  const tile = (a, icon, label, cls = "b-ghost") => ib({ ic: icon, label, cls: `${cls} lg wide sf-tile`, attrs: { "data-a": a } });
  const link = (href, icon, label) => `<a class="b b-ic b-ghost lg wide sf-tile" href="${href}" data-lbl="lbl.${label}" aria-label="${esc(lbl(label))}" title="${esc(lbl(label))}">${ic(icon)}</a>`;
  D.innerHTML = `<h3>${ic("tools-export")}${esc(T("sfData"))}</h3>
    <div class="sf-tiles">${tile("export", "tools-export", "export")}${tile("import", "tools-import", "import")}${tile("reset", "reset", "resetAll", "b-danger")}</div>
    <h3>${ic("key")}${esc(T("sfAccess"))}</h3>
    <div class="sf-tiles">${tile("pin", "key", "changePin")}${link("#tv", "tv", "tvMode")}${link("#qr", "qr", "qrMode")}</div>
    <p class="sf-fine">${esc(T("sfNote"))}</p>`;
  D.querySelectorAll("[data-a]").forEach((b) => (b.onclick = () => ({ export: doExport, import: doImport, reset: doReset, pin: doPin })[b.dataset.a](b)));
  // ссылки на #tv / #qr: пульт закрывается, правки применяются
  D.querySelectorAll("a[href^='#']").forEach((a) => a.addEventListener("click", () => { if (dirty) { dirty = false; refreshMenu(); } }));
}

// окно пульта: срезанная панель; Esc и клик по фону закрывают, фокус возвращается на кнопку, что открыла
function modal(html, onReady, from) {
  const m = el("div", { class: "sf-modal" });
  m.innerHTML = `<div class="sf-mbox b-frame" role="dialog" aria-modal="true">${html}</div>`;
  root.appendChild(m);
  const back = from || document.activeElement;
  // пока окно открыто, пульт под ним inert: Tab и скринридер остаются в окне (кольцо Tab — shell.js)
  const under = [...root.children].filter((n) => n !== m && !n.inert);
  under.forEach((n) => (n.inert = true));
  const shut = () => {
    if (m.classList.contains("off")) return;
    under.forEach((n) => (n.inert = false));
    m.classList.add("off"); setTimeout(() => m.remove(), 200);
    document.removeEventListener("keydown", esc_);
    if (back && back.isConnected) back.focus({ preventScroll: true });
  };
  const esc_ = (e) => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); shut(); } };
  document.addEventListener("keydown", esc_);
  m.addEventListener("click", (e) => { if (e.target === m) shut(); });
  m.querySelectorAll("[data-x]").forEach((b) => (b.onclick = shut));
  const h = $("h4", m);
  if (h) { h.id = `sfm${Date.now()}`; $(".sf-mbox", m).setAttribute("aria-labelledby", h.id); }
  onReady && onReady(m, shut);
  if (!m.contains(document.activeElement)) $(".sf-mbox .b:not([disabled]), .sf-mbox textarea, .sf-mbox input", m)?.focus({ preventScroll: true });
  return m;
}
const xBtn = () => ib({ ic: "close", label: "dialogClose", cls: "b-ghost", attrs: { "data-x": true } });

function exportJSON() {
  const o = loadOv();
  return JSON.stringify({ app: "stone-shop", kind: "overrides", v: 1, at: o.at || Date.now(), hit: o.hit, items: o.items }, null, 2);
}
function doExport(from) {
  const txt = exportJSON();
  modal(`<h4>${ic("tools-export")}${esc(T("sfExport"))}</h4><p>${withArrows(T("sfDevice"))}</p><textarea class="sf-ta" readonly spellcheck="false" aria-label="JSON">${esc(txt)}</textarea>
    <div class="sf-mact">${ib({ ic: "copy", label: "copy", cls: "b-ghost", attrs: { "data-copy": true } })}${ib({ ic: "download", label: "downloadJson", cls: "b-primary", attrs: { "data-dl": true } })}<span class="sf-sp"></span>${xBtn()}</div>`, (m) => {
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
  }, from);
}
function doImport(from) {
  const cur = Object.keys(ov.items).length + (ov.hit ? 1 : 0);
  modal(`<h4>${ic("tools-import")}${esc(T("sfImport"))}</h4><p>${esc(T("sfImportS"))}${cur ? ` · ${esc(fmt(T("sfImportQ"), { n: cur }))}` : ""}</p>
    <textarea class="sf-ta" placeholder="${esc(T("sfImportPh"))}" spellcheck="false" aria-label="JSON"></textarea><div class="sf-merr" role="alert"></div>
    <div class="sf-mact">${ib({ ic: "file", label: "pickFile", cls: "b-ghost", attrs: { "data-file": true } })}<input class="sf-fin" type="file" accept="application/json,.json,text/plain" hidden tabindex="-1">${ib({ ic: "check", label: "replace", cls: "b-primary", attrs: { "data-go": true } })}<span class="sf-sp"></span>${xBtn()}</div>`, (m, shut) => {
    const ta = $(".sf-ta", m), err = $(".sf-merr", m), fin = $(".sf-fin", m);
    $("[data-file]", m).onclick = () => { fin.value = ""; fin.click(); };
    fin.onchange = async (e) => { const f = e.target.files[0]; if (f) ta.value = await f.text(); };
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
  }, from);
}
function doReset(from) {
  modal(`<h4>${ic("reset")}${esc(T("sfReset"))}</h4><p>${esc(T("sfResetQ"))}</p><div class="sf-mact">${ib({ ic: "reset", label: "confirmReset", cls: "b-danger lg", attrs: { "data-yes": true } })}<span class="sf-sp"></span>${ib({ ic: "close", label: "cancel", cls: "b-ghost lg", attrs: { "data-x": true } })}</div>`, (m, shut) => {
    $("[data-yes]", m).onclick = () => { ov = normalize(null); commit(T("sfResetDone")); shut(); renderApp(); toast(T("sfResetDone")); };
    $("[data-x]", m).focus({ preventScroll: true }); // безопасное действие — под фокусом по умолчанию
  }, from);
}
function doPin(from) {
  const f = (k, icon, label) => `<label class="b-field sf-pf" title="${esc(lbl(label))}">${ic(icon)}<input type="password" inputmode="numeric" maxlength="4" pattern="\\d{4}" data-p="${k}" placeholder="${esc(lbl(label))}" aria-label="${esc(lbl(label))}"></label>`;
  modal(`<h4>${ic("key")}${esc(T("sfPin"))}</h4><p>${esc(T("sfNote"))}</p>
    <form class="sf-pinf" autocomplete="off">
      ${f("old", "lock", "pinCur")}${f("new", "key", "pinNew")}${f("rep", "key", "pinRep")}
      <div class="sf-merr" role="alert"></div>
      <div class="sf-mact">${ib({ ic: "check", label: "savePin", cls: "b-primary", type: "submit" })}<span class="sf-sp"></span>${xBtn()}</div>
    </form>`, (m, shut) => {
    const v = (k) => $(`[data-p="${k}"]`, m).value.trim();
    const err = $(".sf-merr", m);
    const bad = (k, msg) => { err.textContent = msg; buzz(30); const fl = $(`[data-p="${k}"]`, m).closest(".b-field"); fl.classList.remove("is-error"); void fl.offsetWidth; fl.classList.add("is-error"); };
    $("[data-p=old]", m).focus();
    $("form", m).onsubmit = (e) => {
      e.preventDefault();
      if (pinHash(v("old")) !== storedHash()) return bad("old", T("sfPinBadOld"));
      if (!/^\d{4}$/.test(v("new"))) return bad("new", T("sfPinFmt"));
      if (v("new") !== v("rep")) return bad("rep", T("sfPinMis"));
      localStorage.setItem(PIN_KEY, pinHash(v("new")));
      shut();
      toast(T("sfPinOk"));
      renderApp();
    };
  }, from);
}

// ——— маршрут ———
function route(h = location.hash) { if (h === "#staff") open(); else close(); }
onReady(() => route());
on("route", route);
on("lang", () => { if (!root) return; $(".sf-gate", root) ? renderGate() : renderApp(); });
// правки пришли из другой вкладки — перерисовать список
on("overrides", () => { if (self || !root || !$(".sf-app", root)) return; ov = loadOv(); renderChips(); renderList(); paintHit(); });
