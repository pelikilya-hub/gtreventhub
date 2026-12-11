// QR для Stone Shop:
//  • qrSvg(text) — чёткий SVG-код (кодировщик node-qrcode, vendor/qrcode.min.js, MIT);
//  • ?t=N в адресе — номер стола: кладём в stone.table (его берёт корзина) и
//    показываем чип «иконка стола + номер» в шапке; из адреса параметр убираем, чтобы не расшарить;
//  • #qr — печатные карточки на столы: A6, по четыре на лист A4, с линиями реза.
// Кнопки — только иконки GTR (ui.js): имя действия в aria-label/title на текущем языке.
import { L, lang, T, $, el, extendLang, on, onReady, toast, buzz, FOCUSABLE } from "./core.js";
import { ib, ic, setLabel } from "./ui.js";

extendLang({
  ru: {
    qrTable: "Стол", qrYour: "Ваш стол", qrYourS: "Заказ и бармен придут сюда",
    qrSet: "Стол {n} — заказ принесём сюда", qrCleared: "Стол сброшен",
    qrTitle: "QR на столы", qrSub: "Карточки A6 — по четыре на лист A4. Распечатай, разрежь по пунктиру, поставь в подставку.",
    qrTheme: "Стиль", qrCards: "{n} {nw} · {p} {pw} A4", qrCardW: ["карточка", "карточки", "карточек"], qrSheetW: ["лист", "листа", "листов"], qrLink: "Ссылка на карточке",
    qrOff: "Нет сети — кодировщик QR не загрузился. Повторим сами, как только связь вернётся.",
    qrScan: "Сканируй", qrCardL: "Меню с живыми фото, макро-шишки, конструктор джойнта и заказ прямо к столу",
    qrCardE: "Live menu, macro buds, joint builder & order to your table",
  },
  en: {
    qrTable: "Table", qrYour: "Your table", qrYourS: "Orders and the bartender come here",
    qrSet: "Table {n} — we’ll bring it here", qrCleared: "Table cleared",
    qrTitle: "Table QR cards", qrSub: "A6 cards — four per A4 sheet. Print, cut along the dashes, put in a stand.",
    qrTheme: "Style", qrCards: "{n} {nw} · {p} A4 {pw}", qrCardW: ["card", "cards"], qrSheetW: ["sheet", "sheets"], qrLink: "Card link",
    qrOff: "Offline — the QR encoder didn’t load. We’ll retry as soon as you’re back online.",
    qrScan: "Scan", qrCardL: "Меню с живыми фото, макро-шишки, конструктор джойнта и заказ прямо к столу",
    qrCardE: "Live menu, macro buds, joint builder & order to your table",
  },
});

const fmt = (s, o) => String(s).replace(/\{(\w+)\}/g, (_, k) => o[k] ?? "");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// множественное число: ru — one/few/many, en — one/other
const plural = (n, forms) => {
  const k = new Intl.PluralRules(lang).select(n);
  return forms.length > 2 ? forms[k === "one" ? 0 : k === "few" ? 1 : 2] : forms[k === "one" ? 0 : 1];
};

// Знак GTR (тот же, что в шапке index.html): квадратная рамка, «G» и красная черта.
// mono — без красного (светлая печать). Декор: aria-hidden.
export function gtrMark(cls = "", mono = false) {
  const red = mono ? "currentColor" : "#E5231B", ink = mono ? "currentColor" : "#FFFFFF";
  return `<svg class="gtr-mark${cls ? " " + esc(cls) : ""}" viewBox="0 0 512 512" aria-hidden="true" focusable="false"><path d="M286 34 L318 34 L304 478 L272 478 Z" fill="${red}"/><path d="M60 60H452V452H60Z M91 91V421H421V91Z" fill="${ink}" fill-rule="evenodd"/><g fill="${ink}" transform="translate(149.072,0) scale(1.08,1)"><path d="M772 -24C1185 -24 1460 229 1460 617V832H784V535H1054C1050 415 956 336 787 336C572 336 460 479 460 744C460 1009 570 1154 781 1154C924 1154 1004 1087 1025 976H1449C1422 1300 1127 1514 764 1514C357 1514 40 1242 40 744C40 273 328 -24 772 -24Z" transform="translate(0.000,355.000) scale(0.129395,-0.129395)"/></g></svg>`;
}

// ——— кодировщик ———
// vendor грузим лениво: он нужен только ТВ и странице карточек
let enc = null;
// неудачный импорт (офлайн, обрыв) не запоминаем — иначе QR сломан до перезагрузки
export function loadQR() { return (enc ||= import("./vendor/qrcode.min.js").catch((e) => { enc = null; throw e; })); }

// Матрица модулей: m[y][x] = true — тёмный
export function qrMatrix(create, text, ecl = "M") {
  const q = create(text, { errorCorrectionLevel: ecl });
  const n = q.modules.size, d = q.modules.data;
  return Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => !!d[y * n + x]));
}

// SVG одним path: тёмные модули на светлой плашке (так читают все сканеры).
// o: { ecl, fg, bg, margin (в модулях), cls }
export async function qrSvg(text, o = {}) {
  const { create } = await loadQR();
  const m = qrMatrix(create, text, o.ecl || "M");
  const n = m.length, mg = o.margin ?? 4, N = n + mg * 2;
  const fg = o.fg || "#0a0b0d", bg = o.bg || "#ffffff";
  // искатели (три больших квадрата) рисуем отдельно — со срезанными углами GTR (↗ ↙); срез меньше модуля,
  // центральные линии искателя (по ним его и находят сканеры) не тронуты
  const finder = (x, y) => (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);
  let d = "";
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!m[y][x] || finder(x, y)) continue;
      // склеиваем горизонтальные пробеги — меньше узлов и без щелей между модулями
      let w = 1;
      while (x + w < n && m[y][x + w] && !finder(x + w, y)) w++;
      d += `M${x + mg} ${y + mg}h${w}v1h${-w}z`;
      x += w - 1;
    }
  }
  // квадрат size×size в (X,Y) со срезом c у правого верхнего и левого нижнего углов
  const cut = (X, Y, size, c) => `M${X} ${Y}h${size - c}l${c} ${c}v${size - c}h${-(size - c)}l${-c} ${-c}z`;
  const eye = (x, y) => {
    const X = x + mg, Y = y + mg;
    // кольцо 7×7 толщиной в модуль (even-odd) + ядро 3×3
    return `<path d="${cut(X, Y, 7, 1.4)}${cut(X + 1, Y + 1, 5, 0.8)}" fill="${fg}" fill-rule="evenodd"/><path d="${cut(X + 2, Y + 2, 3, 0.7)}" fill="${fg}"/>`;
  };
  return `<svg class="${o.cls || "qr-svg"}" viewBox="0 0 ${N} ${N}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" role="img" aria-label="QR: ${esc(text)}">
    <rect width="${N}" height="${N}" fill="${bg}"/><path d="${d}" fill="${fg}"/>
    <g shape-rendering="geometricPrecision">${eye(0, 0)}${eye(n - 7, 0)}${eye(0, n - 7)}</g></svg>`;
}

// ——— адреса ———
// база — текущая страница: на gtrevent.com это /stone/, на stone.bangtaostyle.com — корень
export function baseUrl() { return location.origin + location.pathname.replace(/index\.html$/, ""); }
export const tableUrl = (n) => `${baseUrl()}?t=${encodeURIComponent(n)}`;
export const rollUrl = () => `${baseUrl()}#roll`;

// ——— номер стола из ?t=N ———
const TKEY = "stone.table", QKEY = "stone.tableQR";
const cleanT = (v) => String(v ?? "").trim().replace(/[^\p{L}\p{N} \-#]/gu, "").slice(0, 12);
function readParam() {
  const u = new URL(location.href);
  if (!u.searchParams.has("t")) return;
  const n = cleanT(u.searchParams.get("t"));
  u.searchParams.delete("t");
  history.replaceState(history.state, "", u.pathname + u.search + u.hash);
  if (!n) return;
  try {
    localStorage.setItem(TKEY, n);
    localStorage.setItem(QKEY, JSON.stringify({ n, at: Date.now() }));
  } catch {}
  return n;
}
// фишка живёт, пока номер в корзине совпадает с отсканированным и прошло меньше 10 часов
function currentTable() {
  try {
    const q = JSON.parse(localStorage.getItem(QKEY) || "null");
    if (q && q.n && Date.now() - q.at < 10 * 3600e3 && localStorage.getItem(TKEY) === q.n) return q.n;
  } catch {}
  return null;
}

// чип стола в шапке: иконка + номер (номер — не слово; имя «Стол 7» — в aria-label и title)
function paintChip() {
  const top = $(".top");
  if (!top) return;
  let chip = $(".qr-tchip", top);
  const n = currentTable();
  if (!n) { chip?.remove(); closePop(); return; }
  if (!chip) {
    const t = document.createElement("template");
    t.innerHTML = ib({ ic: "table", label: "table", vars: { n }, cls: "b-chip b-ic-num qr-tchip", attrs: { "aria-haspopup": "dialog", "aria-expanded": "false" } });
    chip = t.content.firstChild;
    const ref = $("#lang", top);
    ref ? top.insertBefore(chip, ref) : top.appendChild(chip);
    chip.onclick = togglePop;
  }
  // номер может быть и словом («VIP») — печатаем как есть, без проверки ui.js на «только цифры»
  let num = $(".b-num", chip);
  if (!num) { num = el("span", { class: "b-num" }); chip.append(num); }
  num.textContent = n;
  setLabel(chip, "table", { n });
}

// Esc закрывает попап, где бы ни был фокус (после тапа по фишке он остаётся на ней)
function escPop(ev) {
  if (ev.key !== "Escape" || !$(".qr-tpop")) return;
  ev.preventDefault(); ev.stopPropagation();
  closePop();
  $(".qr-tchip")?.focus();
}
function closePop() {
  const p = $(".qr-tpop");
  document.removeEventListener("keydown", escPop, true);
  if (!p) return;
  p.remove();
  $(".qr-tchip")?.setAttribute("aria-expanded", "false");
}
function togglePop(e) {
  e?.stopPropagation();
  if ($(".qr-tpop")) return closePop();
  const n = currentTable();
  const pop = el("div", { class: "qr-tpop b-frame", role: "dialog", "aria-label": T("qrYour"), tabindex: "-1" });
  pop.innerHTML = `<div class="qr-tpop-k">${esc(T("qrYour"))}</div><div class="qr-tpop-n">${ic("table")}<b>${esc(n)}</b></div><p>${esc(T("qrYourS"))}</p>
    <form class="qr-tpop-f"><label class="b-field" title="${esc(T("qrTable"))}">${ic("table")}<input inputmode="numeric" maxlength="12" autocomplete="off" aria-label="${esc(T("qrTable"))}"></label>${ib({ ic: "check", label: "tableSave", cls: "b-primary", type: "submit" })}</form>
    ${ib({ ic: "clear", label: "notMyTable", cls: "b-ghost qr-tpop-x" })}`;
  document.body.appendChild(pop);
  $("input", pop).value = n; // свойством: номер — свободный текст гостя
  const chip = $(".qr-tchip");
  chip?.setAttribute("aria-expanded", "true");
  const r = chip.getBoundingClientRect();
  // под чипом, выровнять по его правому краю, но не вылезать за экран
  const pw = pop.offsetWidth;
  pop.style.top = `${r.bottom + 8}px`;
  pop.style.left = `${Math.round(Math.min(Math.max(10, r.right - pw), innerWidth - pw - 10))}px`;
  $("form", pop).onsubmit = (ev) => {
    ev.preventDefault();
    const v = cleanT($("input", pop).value);
    if (!v) return;
    localStorage.setItem(TKEY, v);
    localStorage.setItem(QKEY, JSON.stringify({ n: v, at: Date.now() }));
    buzz(10); closePop(); paintChip();
    $(".qr-tchip")?.focus();
    toast(fmt(T("qrSet"), { n: v }));
  };
  $(".qr-tpop-x", pop).onclick = () => {
    localStorage.removeItem(QKEY);
    if (localStorage.getItem(TKEY) === n) localStorage.removeItem(TKEY);
    closePop(); paintChip(); toast(T("qrCleared"));
    $(".qr-tchip")?.focus();
  };
  // попап живёт в конце <body> (position: fixed), а не рядом с фишкой — Tab ведём сами:
  // поле → «сохранить» → «не мой стол»; дальше — к следующей кнопке шапки, Shift+Tab с поля — на фишку
  pop.addEventListener("keydown", (ev) => {
    if (ev.key !== "Tab" || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const f = [...pop.querySelectorAll("input, button:not([disabled])")];
    const first = f[0], last = f[f.length - 1], c = $(".qr-tchip");
    if (ev.shiftKey && (document.activeElement === first || document.activeElement === pop)) { ev.preventDefault(); closePop(); c?.focus(); }
    else if (!ev.shiftKey && document.activeElement === last) {
      ev.preventDefault();
      const all = c ? [...document.querySelectorAll(FOCUSABLE)].filter((x) => !(x instanceof SVGElement) && x.getClientRects().length && !x.closest("[inert], .qr-tpop")) : [];
      closePop();
      (all[all.indexOf(c) + 1] || c)?.focus();
    }
  });
  document.addEventListener("keydown", escPop, true);
  // фокус — внутрь попапа, иначе с клавиатуры до него не дойти: с клавиатуры и мыши — в поле номера,
  // с пальца — на сам попап (скринридер читает его, а экранная клавиатура не выскакивает без спроса)
  const finger = e && e.detail > 0 && matchMedia("(pointer: coarse)").matches;
  (finger ? pop : $("input", pop)).focus({ preventScroll: true });
}
document.addEventListener("click", (e) => { if (!e.target.closest(".qr-tpop, .qr-tchip")) closePop(); });
addEventListener("resize", closePop);

// ——— #qr: карточки на столы ———
const RKEY = "stone.qrCards";
const opts = () => { try { return { from: 1, to: 12, theme: "night", ...JSON.parse(localStorage.getItem(RKEY) || "{}") }; } catch { return { from: 1, to: 12, theme: "night" }; } };
const saveOpts = (o) => { try { localStorage.setItem(RKEY, JSON.stringify(o)); } catch {} };
let page = null, seq = 0, focusBack = null;

async function card(n, theme) {
  const url = tableUrl(n);
  const svg = await qrSvg(url, { ecl: "Q", fg: "#0a0b0d", bg: "#ffffff", margin: 3 });
  const num = String(n).padStart(2, "0");
  return `<article class="qc">
    <div class="qc-in">
      <div class="qc-top"><div class="qc-logo">${gtrMark("qc-mark", theme === "day")}<span><b>Stone</b> Shop</span></div><div class="qc-by">BY GTR · HAAD RIN</div></div>
      <i class="qc-neon" aria-hidden="true"></i>
      <div class="qc-k">${esc(L.ru.qrTable)} · ${esc(L.en.qrTable)}</div>
      <div class="qc-n${num.length > 3 ? " sm" : ""}">${esc(num)}</div>
      <div class="qc-qr"><div class="qc-qrb">${svg}</div><span class="qc-scan">${esc(L.ru.qrScan)} · ${esc(L.en.qrScan)}</span></div>
      <p class="qc-l">${esc(T("qrCardL"))}</p><p class="qc-e">${esc(T("qrCardE"))}</p>
      <div class="qc-foot"><span>KOH PHANGAN · FULL MOON EDITION</span><span class="qc-age">20+</span></div>
    </div>
  </article>`;
}

async function renderCards() {
  if (!page) return;
  const o = opts();
  const my = ++seq;
  const from = Math.max(1, Math.min(999, o.from | 0)), to = Math.max(from, Math.min(from + 99, o.to | 0));
  const list = [];
  for (let i = from; i <= to; i++) list.push(i);
  let cards;
  try { cards = await Promise.all(list.map((n) => card(n, o.theme))); }
  catch (e) {
    // кодировщик не доехал: понятная плашка и повтор по кнопке или при возврате сети
    if (my !== seq || !page) return;
    console.warn(e);
    $(".qrp-sheets", page).innerHTML = `<div class="qrp-off b-frame">${ic("offline", "qrp-off-ic")}<p>${esc(T("qrOff"))}</p>${ib({ ic: "again", label: "retry", cls: "b-primary lg" })}</div>`;
    $(".qrp-off .b", page).onclick = renderCards;
    $(".qrp-count", page).textContent = "";
    return;
  }
  if (my !== seq || !page) return;
  const sheets = [];
  for (let i = 0; i < cards.length; i += 4) sheets.push(`<section class="qc-sheet">${cards.slice(i, i + 4).join("")}</section>`);
  $(".qrp-sheets", page).innerHTML = sheets.join("");
  page.dataset.theme = o.theme;
  $(".qrp-count", page).textContent = fmt(T("qrCards"), { n: cards.length, nw: plural(cards.length, T("qrCardW")), p: sheets.length, pw: plural(sheets.length, T("qrSheetW")) });
}

function chrome() {
  const o = opts();
  const had = document.activeElement?.closest?.(".qrp-bar [data-k], .qrp-bar [data-th]");
  const hadSel = had ? (had.dataset.k ? `[data-k="${had.dataset.k}"]` : `[data-th="${had.dataset.th}"]`) : "";
  const seg = (th, icon, label) => ib({ ic: icon, label, cls: "", attrs: { role: "radio", "aria-checked": o.theme === th ? "true" : "false", "data-th": th, tabindex: o.theme === th ? "0" : "-1" } });
  $(".qrp-bar", page).innerHTML = `
    <div class="qrp-top">
      <div class="qrp-h"><div class="kicker">STONE SHOP · PRINT</div><h2>${esc(T("qrTitle"))}</h2><p>${esc(T("qrSub"))}</p></div>
      ${ib({ ic: "close", label: "qrClose", cls: "b-ghost qrp-x" })}
    </div>
    <div class="qrp-ctl">
      <div class="qrp-rng">
        <label class="b-field" title="${esc(T("lbl.tablesFrom"))}">${ic("table")}<input type="number" min="1" max="999" value="${o.from}" data-k="from" aria-label="${esc(T("lbl.tablesFrom"))}"></label>
        <span class="qrp-dash" aria-hidden="true">–</span>
        <label class="b-field" title="${esc(T("lbl.tablesTo"))}"><input type="number" min="1" max="999" value="${o.to}" data-k="to" aria-label="${esc(T("lbl.tablesTo"))}"></label>
      </div>
      <div class="b-seg qrp-seg" role="radiogroup" aria-label="${esc(T("qrTheme"))}">${seg("night", "theme-night", "styleNight")}${seg("day", "theme-day", "styleLight")}</div>
      <span class="qrp-count mono"></span>
      ${ib({ ic: "print", label: "print", cls: "b-primary lg qrp-print" })}
    </div>
    <div class="qrp-link mono">${esc(T("qrLink"))}: ${esc(tableUrl("N"))}</div>`;
  page.querySelectorAll("[data-k]").forEach((inp) => (inp.onchange = () => {
    const v = opts(); v[inp.dataset.k] = Math.max(1, Math.min(999, parseInt(inp.value, 10) || 1));
    if (v.to < v.from) v.to = v.from;
    saveOpts(v); chrome(); renderCards();
  }));
  const pick = (th) => { const v = opts(); if (v.theme === th) return; v.theme = th; saveOpts(v); chrome(); renderCards(); };
  page.querySelectorAll("[data-th]").forEach((b) => {
    b.onclick = () => pick(b.dataset.th);
    // радиогруппа: стрелки переключают стиль
    b.onkeydown = (e) => { if (/^Arrow(Left|Right|Up|Down)$/.test(e.key)) { e.preventDefault(); e.stopPropagation(); pick(b.dataset.th === "night" ? "day" : "night"); $(`.qrp-bar [data-th="${opts().theme}"]`, page)?.focus(); } };
  });
  $(".qrp-print", page).onclick = () => window.print();
  $(".qrp-x", page).onclick = leave;
  if (hadSel) $(`.qrp-bar ${hadSel}`, page)?.focus({ preventScroll: true });
}

function openPage() {
  if (!page) {
    // фокус клавиатуры — на страницу печати (меню под ней inert, shell.js); после выхода вернём, где был
    focusBack = document.activeElement !== document.body ? document.activeElement : null;
    page = el("div", { class: "qrp", id: "qrPage", role: "dialog", "aria-modal": "true", "aria-label": T("qrTitle"), tabindex: "-1" });
    page.innerHTML = `<div class="qrp-bar"></div><div class="qrp-sheets"></div>`;
    document.body.appendChild(page);
    page.focus({ preventScroll: true });
  }
  // Esc закрывает страницу печати, где бы ни был фокус (клик по фону уводит его на body)
  document.removeEventListener("keydown", escPage);
  document.addEventListener("keydown", escPage);
  document.body.classList.add("qr-on", "lock");
  chrome();
  renderCards();
}
function escPage(e) { if (e.key === "Escape" && page && !e.defaultPrevented) { e.preventDefault(); leave(); } }
function closePage() {
  if (!page) return;
  document.removeEventListener("keydown", escPage);
  page.remove(); page = null;
  document.body.classList.remove("qr-on");
  if (!document.querySelector(".sheet.on, .drawer.on, .builder.on")) document.body.classList.remove("lock");
  const b = focusBack; focusBack = null;
  // когда shell.js снимет inert со страницы; другой режим уже забрал фокус — не трогаем
  setTimeout(() => { if (b && b.isConnected && !b.closest("[inert]") && (!document.activeElement || document.activeElement === document.body)) b.focus({ preventScroll: true }); }, 0);
}
function leave() { history.replaceState(history.state, "", location.pathname + location.search); closePage(); }

function route(h = location.hash) { if (h === "#qr") openPage(); else closePage(); }

const fromQR = readParam();
onReady(() => {
  paintChip();
  if (fromQR) setTimeout(() => toast(fmt(T("qrSet"), { n: fromQR })), 900);
  route();
});
on("route", route);
on("lang", () => { paintChip(); closePop(); if (page) { page.setAttribute("aria-label", T("qrTitle")); chrome(); renderCards(); } });
// номер могли поменять в корзине — фишка исчезает, если он больше не совпадает
on("cart:changed", paintChip);
on("order:placed", () => setTimeout(paintChip, 0));
addEventListener("storage", (e) => { if (e.key === TKEY || e.key === QKEY) paintChip(); });
addEventListener("online", () => { if (page && $(".qrp-off", page)) renderCards(); });
