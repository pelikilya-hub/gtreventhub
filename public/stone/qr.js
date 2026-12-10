// QR для Stone Shop:
//  • qrSvg(text) — чёткий SVG-код (кодировщик node-qrcode, vendor/qrcode.min.js, MIT);
//  • ?t=N в адресе — номер стола: кладём в stone.table (его берёт корзина) и
//    показываем фишку «Стол N» в шапке; из адреса параметр убираем, чтобы не расшарить;
//  • #qr — печатные карточки на столы: A6, по четыре на лист A4, с линиями реза.
import { L, lang, T, $, el, extendLang, on, onReady, toast, buzz } from "./core.js";

extendLang({
  ru: {
    qrTable: "Стол", qrYour: "Ваш стол", qrYourS: "Заказ и бармен придут сюда", qrChange: "Сохранить", qrNotMine: "Это не мой стол",
    qrSet: "Стол {n} — заказ принесём сюда", qrCleared: "Стол сброшен",
    qrTitle: "QR на столы", qrSub: "Карточки A6 — по четыре на лист A4. Распечатай, разрежь по пунктиру, поставь в подставку.",
    qrFrom: "Столы с", qrTo: "по", qrTheme: "Стиль", qrNight: "Ночь", qrDay: "Светлый · экономия чернил",
    qrPrint: "🖨 Печать", qrClose: "✕", qrCards: "{n} {nw} · {p} {pw} A4", qrCardW: ["карточка", "карточки", "карточек"], qrSheetW: ["лист", "листа", "листов"], qrLink: "Ссылка на карточке",
    qrOff: "Нет сети — кодировщик QR не загрузился. Повторим сами, как только связь вернётся.", qrRetry: "↻ Повторить",
    qrScan: "Сканируй", qrCardL: "Меню с живыми фото, макро-шишки, конструктор джойнта и заказ прямо к столу",
    qrCardE: "Live menu, macro buds, joint builder & order to your table",
  },
  en: {
    qrTable: "Table", qrYour: "Your table", qrYourS: "Orders and the bartender come here", qrChange: "Save", qrNotMine: "Not my table",
    qrSet: "Table {n} — we’ll bring it here", qrCleared: "Table cleared",
    qrTitle: "Table QR cards", qrSub: "A6 cards — four per A4 sheet. Print, cut along the dashes, put in a stand.",
    qrFrom: "Tables", qrTo: "to", qrTheme: "Style", qrNight: "Night", qrDay: "Light · saves ink",
    qrPrint: "🖨 Print", qrClose: "✕", qrCards: "{n} {nw} · {p} A4 {pw}", qrCardW: ["card", "cards"], qrSheetW: ["sheet", "sheets"], qrLink: "Card link",
    qrOff: "Offline — the QR encoder didn’t load. We’ll retry as soon as you’re back online.", qrRetry: "↻ Retry",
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
// o: { ecl, fg, bg, margin (в модулях), dots (скругление модулей), cls }
export async function qrSvg(text, o = {}) {
  const { create } = await loadQR();
  const m = qrMatrix(create, text, o.ecl || "M");
  const n = m.length, mg = o.margin ?? 4, N = n + mg * 2;
  const fg = o.fg || "#0a0b0d", bg = o.bg || "#fff7d6";
  // искатели (три больших квадрата) рисуем отдельно — скруглёнными, это фирменно и не мешает чтению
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
  const eye = (x, y) => {
    const X = x + mg, Y = y + mg;
    return `<rect x="${X + 0.5}" y="${Y + 0.5}" width="6" height="6" rx="1.6" fill="none" stroke="${fg}" stroke-width="1"/><rect x="${X + 2}" y="${Y + 2}" width="3" height="3" rx="0.8" fill="${fg}"/>`;
  };
  return `<svg class="${o.cls || "qr-svg"}" viewBox="0 0 ${N} ${N}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" role="img" aria-label="QR: ${esc(text)}">
    <rect width="${N}" height="${N}" rx="${mg * 0.6}" fill="${bg}"/><path d="${d}" fill="${fg}"/>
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

function paintChip() {
  const top = $(".top");
  if (!top) return;
  let chip = $(".qr-tchip", top);
  const n = currentTable();
  if (!n) { chip?.remove(); closePop(); return; }
  if (!chip) {
    chip = el("button", { class: "pill qr-tchip", type: "button", "aria-haspopup": "dialog" });
    const ref = $("#lang", top);
    ref ? top.insertBefore(chip, ref) : top.appendChild(chip);
    chip.onclick = togglePop;
  }
  chip.innerHTML = `<i></i><span>${esc(T("qrTable"))}</span><b>${esc(n)}</b>`;
  chip.setAttribute("aria-label", `${T("qrTable")} ${n}`);
}

function closePop() { $(".qr-tpop")?.remove(); }
function togglePop(e) {
  e?.stopPropagation();
  if ($(".qr-tpop")) return closePop();
  const n = currentTable();
  const pop = el("div", { class: "qr-tpop", role: "dialog" });
  pop.innerHTML = `<div class="qr-tpop-k">${esc(T("qrYour"))}</div><div class="qr-tpop-n">${esc(n)}</div><p>${esc(T("qrYourS"))}</p>
    <form class="qr-tpop-f"><input class="field" inputmode="numeric" maxlength="12" value="${esc(n)}" aria-label="${esc(T("qrTable"))}"><button class="btn lime" type="submit">${esc(T("qrChange"))}</button></form>
    <button class="qr-tpop-x" type="button">${esc(T("qrNotMine"))}</button>`;
  document.body.appendChild(pop);
  const r = $(".qr-tchip").getBoundingClientRect();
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
    toast(fmt(T("qrSet"), { n: v }));
  };
  $(".qr-tpop-x", pop).onclick = () => {
    localStorage.removeItem(QKEY);
    if (localStorage.getItem(TKEY) === n) localStorage.removeItem(TKEY);
    closePop(); paintChip(); toast(T("qrCleared"));
  };
}
document.addEventListener("click", (e) => { if (!e.target.closest(".qr-tpop, .qr-tchip")) closePop(); });
addEventListener("resize", closePop);

// ——— #qr: карточки на столы ———
const RKEY = "stone.qrCards";
const opts = () => { try { return { from: 1, to: 12, theme: "night", ...JSON.parse(localStorage.getItem(RKEY) || "{}") }; } catch { return { from: 1, to: 12, theme: "night" }; } };
const saveOpts = (o) => { try { localStorage.setItem(RKEY, JSON.stringify(o)); } catch {} };
let page = null, seq = 0;

const palmsSvg = `<svg class="qc-palms" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path d="M8 40 Q10 22 14 12" /><path d="M14 12 q-7 -1 -12 4 M14 12 q-5 -5 -11 -4 M14 12 q2 -6 8 -7 M14 12 q7 -2 11 3 M14 12 q5 3 6 9"/><path d="M86 40 Q84 24 80 15"/><path d="M80 15 q7 -1 12 4 M80 15 q5 -5 11 -4 M80 15 q-2 -6 -8 -7 M80 15 q-7 -2 -11 3 M80 15 q-5 3 -6 9"/><path d="M0 38 Q25 33 50 37 T100 36 V40 H0Z" class="g"/></svg>`;

async function card(n, theme) {
  const url = tableUrl(n);
  const svg = await qrSvg(url, { ecl: "Q", fg: theme === "day" ? "#0a0b0d" : "#0a0b0d", bg: theme === "day" ? "#ffffff" : "#fff7d6", margin: 3 });
  const num = String(n).padStart(2, "0");
  return `<article class="qc">
    <div class="qc-in">
      <div class="qc-top"><div class="qc-logo"><b>Stone</b> Shop</div><div class="qc-by">BY GTR · HAAD RIN</div></div>
      <div class="qc-moon" aria-hidden="true"></div>
      <div class="qc-k">${esc(L.ru.qrTable)} · ${esc(L.en.qrTable)}</div>
      <div class="qc-n${num.length > 3 ? " sm" : ""}">${esc(num)}</div>
      <div class="qc-qr">${svg}<span class="qc-scan">${esc(L.ru.qrScan)} · ${esc(L.en.qrScan)}</span></div>
      <p class="qc-l">${esc(T("qrCardL"))}</p><p class="qc-e">${esc(T("qrCardE"))}</p>
      <div class="qc-foot"><span>KOH PHANGAN · FULL MOON EDITION</span><span>20+</span></div>
      ${palmsSvg}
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
    $(".qrp-sheets", page).innerHTML = `<div class="qrp-off"><b>📡</b><p>${esc(T("qrOff"))}</p><button class="btn lime" type="button">${esc(T("qrRetry"))}</button></div>`;
    $(".qrp-off button", page).onclick = renderCards;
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
  $(".qrp-bar", page).innerHTML = `
    <div class="qrp-h"><div class="kicker">STONE SHOP · PRINT</div><h2>${esc(T("qrTitle"))}</h2><p>${esc(T("qrSub"))}</p></div>
    <div class="qrp-ctl">
      <label class="qrp-rng">${esc(T("qrFrom"))} <input class="field" type="number" min="1" max="999" value="${o.from}" data-k="from"> ${esc(T("qrTo"))} <input class="field" type="number" min="1" max="999" value="${o.to}" data-k="to"></label>
      <div class="qrp-seg" role="radiogroup" aria-label="${esc(T("qrTheme"))}"><button data-th="night" class="${o.theme === "night" ? "on" : ""}">🌙 ${esc(T("qrNight"))}</button><button data-th="day" class="${o.theme === "day" ? "on" : ""}">☀️ ${esc(T("qrDay"))}</button></div>
      <span class="qrp-count mono"></span>
      <button class="btn lime qrp-print">${esc(T("qrPrint"))}</button>
      <button class="pill qrp-x" aria-label="close">${esc(T("qrClose"))}</button>
    </div>
    <div class="qrp-link mono">${esc(T("qrLink"))}: ${esc(tableUrl("N"))}</div>`;
  page.querySelectorAll("[data-k]").forEach((inp) => (inp.onchange = () => {
    const v = opts(); v[inp.dataset.k] = Math.max(1, Math.min(999, parseInt(inp.value, 10) || 1));
    if (v.to < v.from) v.to = v.from;
    saveOpts(v); chrome(); renderCards();
  }));
  page.querySelectorAll("[data-th]").forEach((b) => (b.onclick = () => { const v = opts(); v.theme = b.dataset.th; saveOpts(v); chrome(); renderCards(); }));
  $(".qrp-print", page).onclick = () => window.print();
  $(".qrp-x", page).onclick = leave;
}

function openPage() {
  if (!page) {
    page = el("div", { class: "qrp", id: "qrPage" });
    page.innerHTML = `<div class="qrp-bar"></div><div class="qrp-sheets"></div>`;
    document.body.appendChild(page);
  }
  document.body.classList.add("qr-on", "lock");
  chrome();
  renderCards();
}
function closePage() {
  if (!page) return;
  page.remove(); page = null;
  document.body.classList.remove("qr-on");
  if (!document.querySelector(".sheet.on, .drawer.on, .builder.on")) document.body.classList.remove("lock");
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
on("lang", () => { paintChip(); closePop(); if (page) { chrome(); renderCards(); } });
// номер могли поменять в корзине — фишка исчезает, если он больше не совпадает
on("cart:changed", paintChip);
on("order:placed", () => setTimeout(paintChip, 0));
addEventListener("storage", (e) => { if (e.key === TKEY || e.key === QKEY) paintChip(); });
addEventListener("online", () => { if (page && $(".qrp-off", page)) renderCards(); });
