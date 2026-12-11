// Заказ → бармену в Telegram (через /api/stone-order).
// Что делает модуль:
//  • на order:placed шлёт заказ и показывает живой статус прямо на чеке;
//  • без сети или при сбое кладёт заказ в очередь (localStorage) и досылает
//    сам — по событию online, при возврате во вкладку и по таймеру с бэкоффом;
//  • в корзину добавляет кнопку «Позвать бармена» (ic-call) рядом с полем столика,
//    полоску статуса последнего заказа и настоящие фото в миниатюрах.
// Повтор безопасен: у заказа есть id, сервер второй раз в чат не пишет.
import { T, lang, on, onReady, extendLang, $, el, toast, buzz, strainById, fmtG, api } from "./core.js";
import { METHODS, SIZES, PAPERS, WRAPS, FILTERS, ADDONS, TOPPINGS, PRODUCTS } from "./data.js";
import { ic, ib, setLabel, setNum, showTip } from "./ui.js";

const API = "/api/stone-order";
const QKEY = "stone.outbox"; // очередь неотправленного
const LKEY = "stone.lastOrder"; // {id,no,st,at} — для полоски в корзине
const CKEY = "stone.callAt"; // когда последний раз звали бармена
const COOLDOWN = 45_000;
const MAX_AGE = 3 * 3600_000; // заказ старше трёх часов уже никому не нужен
const MAX_TRIES = 40;
const BACKOFF = [3, 8, 20, 45, 90, 180, 300]; // секунды

extendLang({
  ru: {
    osSending: "Отправляем бармену…", osSendingS: "Обычно пара секунд",
    osDone: "Бармен получил заказ", osDoneS: "Готовим — принесём к столику",
    osShow: "Покажите номер на баре", osNc: "Бармен примет заказ по номеру",
    osOffline: "Нет сети — отправим сами, как только появится", osRetry: "Бар не ответил — повторим сами…",
    osToast: "Заказ #{no} у бармена", osStripDone: "у бармена", osStripWait: "ждёт отправки", osStripSending: "отправляем…", osStripNc: "покажите номер на баре",
    osOrder: "Заказ", osRetryBtn: "Повторить",
    osPart: "Бармен получил заказ — но не весь", osPartS: "Слишком длинный — покажите номер на баре, сверим остальное",
    callBtn: "Позвать бармена", callHint: "Лёд, зажигалка, вопрос по меню — позовём к столику",
    callSending: "Зовём…", callDone: "Бармен уже идёт", callWait: "Ещё раз — через {s} с",
    callFail: "Не дозвались — помашите бару", callNoTable: "Напишите номер столика или имя",
    // 429 со scope:"table" — этот столик уже звал, бармен в курсе
    callLimit: "Бармен уже в курсе — чуть подождите",
    // 429 со scope:"ip" (или без scope) — перегружен сервис, а не «бармен в курсе»
    callBusy: "Сервис занят — подойдите, пожалуйста, к бару",
    "lbl.oPlace": "Оформить заказ на {p} ฿", "lbl.oRetry": "Отправить заказ ещё раз",
  },
  en: {
    osSending: "Sending to the bar…", osSendingS: "Usually takes a second",
    osDone: "The bartender got your order", osDoneS: "We’re on it — we’ll bring it over",
    osShow: "Show this number at the bar", osNc: "The bartender will take it by number",
    osOffline: "Offline — we’ll send it as soon as you’re back", osRetry: "No answer from the bar — retrying…",
    osToast: "Order #{no} reached the bar", osStripDone: "at the bar", osStripWait: "waiting to send", osStripSending: "sending…", osStripNc: "show the number at the bar",
    osOrder: "Order", osRetryBtn: "Retry",
    osPart: "The bar got your order — not all of it", osPartS: "It’s a long one — show the number at the bar so we check the rest",
    callBtn: "Call the bartender", callHint: "Ice, a lighter, a menu question — we’ll come over",
    callSending: "Calling…", callDone: "The bartender is on the way", callWait: "Again in {s}s",
    callFail: "Couldn’t reach the bar — give us a wave", callNoTable: "Enter your table number or name",
    callLimit: "The bar already knows — hang on a sec",
    callBusy: "Service is busy — please come to the bar",
    "lbl.oPlace": "Place order for {p} ฿", "lbl.oRetry": "Send the order again",
  },
});

const fmt = (s, o) => String(s).replace(/\{(\w+)\}/g, (_, k) => o[k] ?? "");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// битое или чужого типа значение → значение по умолчанию (тип сверяем с d)
const load = (k, d) => {
  try {
    const v = JSON.parse(localStorage.getItem(k) || "null");
    if (v == null) return d;
    if (Array.isArray(d)) return Array.isArray(v) ? v : d;
    if (d === null) return typeof v === "object" && !Array.isArray(v) ? v : d;
    return typeof v === typeof d ? v : d;
  } catch { return d; }
};
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

// ——— состав для бармена: всегда по-русски, с подписями ———
const ru = (arr, id) => (arr.find((x) => x.id === id) || {}).ru || id || "—";
function recipeRu(sp) {
  if (!sp || !Array.isArray(sp.strains)) return "";
  const bong = sp.method === "bong";
  const size = SIZES.find((x) => x.id === sp.size);
  const lines = [
    "Сорта: " + (sp.strains.map((s) => `${strainById(s.id)?.name || s.id} ${fmtG(s.g)} г`).join(" + ") || "—"),
    "Способ: " + ru(METHODS, sp.method) + (!bong && size ? ` · ${size.name}` : "") + (sp.method === "spliff" ? ` · табак ${sp.tobacco ?? 0}%` : ""),
  ];
  if (!bong) lines.push("Бумага: " + ru(sp.method === "blunt" ? WRAPS : PAPERS, sp.paper), "Фильтр: " + ru(FILTERS, sp.filter));
  if (sp.addons?.length) lines.push("Добавки: " + sp.addons.map((id) => ru(ADDONS, id)).join(", "));
  if (!bong && sp.toppings?.length) lines.push("Топпинги: " + sp.toppings.map((id) => ru(TOPPINGS, id)).join(", "));
  return lines.join("\n");
}
const nameRu = (c) => String(c.name || "").replace(/^Joint\b/, "Джойнт").replace(/ · ([\d.]+) g$/, " · $1 г");

function payloadOf(o) {
  return {
    type: "order",
    id: `o${o.at}-${o.no}`,
    no: o.no,
    table: o.tbl || "",
    lang,
    total: o.total,
    // id/kind/вес/рецепт — чтобы сервер сверил цену с прайсом, а не верил нашей цифре
    items: (o.cart || []).map((c) => ({
      name: nameRu(c), qty: c.qty, price: c.price, sub: c.kind === "j" ? recipeRu(c.spec) || c.sub || "" : "",
      kind: c.kind, id: c.id, ...(String(c.key).includes("@") ? { g: Number(String(c.key).split("@")[1]) || 1 } : {}),
      ...(c.kind === "j" && c.spec ? { spec: c.spec } : {}),
    })),
  };
}

// ——— сеть ———
// Ответ сервера → что делать: done (у бармена), final (повтор бессмыслен),
// retry (сбой, повторим), offline (связи нет вовсе).
async function post(body) {
  if (navigator.onLine === false) return { kind: "offline" };
  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(), 12_000);
  try {
    const res = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: ctl.signal, keepalive: true });
    const j = await res.json().catch(() => ({}));
    if (res.ok && j.delivered) return { kind: "done", partial: !!j.partial };
    if (j.reason === "not-configured") return { kind: "final", reason: "nc" };
    // лимит: scope "table" — этот столик уже звал/заказывал, "ip" — общий лимит с адреса (сервис занят)
    if (res.status === 429) return { kind: "retry", reason: "limit", scope: j.scope === "table" || j.scope === "ip" ? j.scope : "" };
    if (res.status === 409) return { kind: "retry" }; // этот заказ прямо сейчас шлёт другая вкладка — повторим и получим dup
    // прочие 4xx — кривой заказ или ручки нет (статика без сервера), 501 — то же: ждать нечего
    if ((res.status >= 400 && res.status < 500 && res.status !== 408) || res.status === 501) return { kind: "final", reason: "nc" };
    return { kind: "retry" };
  } catch {
    return { kind: navigator.onLine === false ? "offline" : "retry" };
  } finally {
    clearTimeout(tm);
  }
}

// ——— статусы ———
// st: sending | done | part (дошёл не целиком) | nc | offline | retry
const ST = new Map(); // id → st (в этой вкладке)
function setStatus(id, no, st) {
  const prev = ST.get(id);
  ST.set(id, st);
  const last = load(LKEY, null);
  if (!last || last.id === id) save(LKEY, { id, no, st, at: last?.at || Date.now() });
  paintTicket(id);
  paintStrip();
  if ((st === "done" || st === "part") && prev !== st && !ticketShows(id)) toast(fmt(T("osToast"), { no }));
}

// иконки статуса — из спрайта GTR (ic-*)
const ICON = { sending: "spinner", done: "check", part: "warning", nc: "bar", offline: "offline", retry: "again" };
const TEXT = {
  sending: ["osSending", "osSendingS"],
  done: ["osDone", "osDoneS"],
  part: ["osPart", "osPartS"],
  nc: ["osShow", "osNc"],
  offline: ["osShow", "osOffline"],
  retry: ["osShow", "osRetry"],
};

let ticketId = null; // какой заказ сейчас на чеке
const ticketShows = (id) => ticketId === id && $("#ticket")?.classList.contains("on");
function paintTicket(id) {
  if (id && id !== ticketId) return;
  const tk = $("#ticket .tk");
  if (!tk || !ticketId) return;
  const st = ST.get(ticketId) || "sending";
  let box = $(".ost", tk);
  if (!box) {
    box = el("div", { class: "ost", role: "status", "aria-live": "polite" });
    const hr = $("hr", tk);
    hr ? tk.insertBefore(box, hr) : tk.appendChild(box);
  }
  if (box.dataset.st === st && box.dataset.lang === lang) return;
  const [a, b] = TEXT[st];
  box.dataset.st = st;
  box.dataset.lang = lang;
  box.innerHTML = `<i class="ost-ic">${ic(ICON[st])}</i><div class="ost-tx"><b>${esc(T(a))}</b><small>${esc(T(b))}</small></div>`;
  // статус заменяет подсказку «покажите номер» под итогом
  tk.classList.add("ost-on");
  tk.classList.toggle("ost-ok", st === "done");
  if (st === "done") buzz([12, 60, 18]);
}

// ——— очередь ———
let flushing = false;
let rerun = false; // просили отправить, пока шла прошлая отправка
let timer = 0;
const queue = () => load(QKEY, []).filter((e) => e && typeof e === "object" && typeof e.id === "string" && e.body && typeof e.body === "object");
const putQueue = (q) => save(QKEY, q);
function enqueue(body) {
  const q = queue().filter((e) => e.id !== body.id);
  q.push({ id: body.id, no: body.no, body, tries: 0, next: 0, first: Date.now() });
  putQueue(q);
}
function settle(id, patch) {
  const q = queue();
  const e = q.find((x) => x.id === id);
  if (!e) return;
  if (patch === null) putQueue(q.filter((x) => x.id !== id));
  else { Object.assign(e, patch); putQueue(q); }
}

// Очередь общая для всех вкладок (localStorage): две открытые вкладки по событию online
// отправили бы один заказ дважды. Отправляет одна — под Web Lock; без Web Locks —
// аренда записи (lease) на время запроса. Запись перечитываем уже под замком.
const TAB = Math.random().toString(36).slice(2, 10);
const LEASE = 20_000;
const withLock = (fn) => (navigator.locks?.request ? navigator.locks.request("stone-outbox", fn) : fn());
async function flush(force = false) {
  if (flushing) { rerun ||= force; return; }
  flushing = true;
  clearTimeout(timer);
  try { await withLock(() => flushLocked(force)); }
  finally {
    flushing = false;
    if (rerun) { rerun = false; setTimeout(() => flush(true), 0); } else schedule();
  }
}
async function flushLocked(force) {
    for (const snap of queue()) {
      const e = queue().find((x) => x.id === snap.id); // другая вкладка могла уже отправить
      if (!e) continue;
      if (Date.now() - e.first > MAX_AGE || e.tries >= MAX_TRIES) { settle(e.id, null); setStatus(e.id, e.no, "nc"); continue; }
      if (!force && e.next > Date.now()) continue;
      if (e.lease && e.lease.tab !== TAB && e.lease.until > Date.now()) continue; // шлёт соседняя вкладка
      settle(e.id, { lease: { tab: TAB, until: Date.now() + LEASE } });
      if (!ST.has(e.id)) ST.set(e.id, "sending");
      const r = await post(e.body);
      if (r.kind === "done") { settle(e.id, null); setStatus(e.id, e.no, r.partial ? "part" : "done"); continue; }
      if (r.kind === "final") { settle(e.id, null); setStatus(e.id, e.no, "nc"); continue; }
      const tries = e.tries + 1;
      settle(e.id, { tries, lease: null, next: Date.now() + BACKOFF[Math.min(tries - 1, BACKOFF.length - 1)] * 1000 });
      setStatus(e.id, e.no, r.kind === "offline" ? "offline" : "retry");
    }
}
function schedule() {
  clearTimeout(timer);
  const q = queue();
  if (!q.length) return;
  const at = Math.min(...q.map((e) => e.next || 0));
  timer = setTimeout(() => flush(), Math.max(800, at - Date.now()));
}

// ——— заказ оформлен ———
on("order:placed", (o) => {
  if (!o || !o.cart?.length) return;
  const body = payloadOf(o);
  ticketId = body.id;
  save(LKEY, { id: body.id, no: o.no, st: "sending", at: Date.now() });
  ST.set(body.id, "sending");
  paintTicket(body.id);
  enqueue(body);
  flush(true);
});

// ——— полоска статуса и «Позвать бармена» в корзине ———
const STRIP_IC = { done: "check", part: "warning", nc: "bar", offline: "offline", retry: "warning", sending: "spinner" };
function paintStrip() {
  const D = $("#drawer");
  if (!D || !D.firstElementChild) return;
  let s = $(".ostrip", D);
  const last = load(LKEY, null);
  const fresh = last && Date.now() - last.at < (last.st === "done" ? 45 * 60_000 : MAX_AGE);
  if (!fresh) { s?.remove(); return; }
  if (!s) {
    s = el("div", { class: "ostrip", role: "status" });
    const hd = $(".hd", D);
    hd ? hd.after(s) : D.prepend(s);
  }
  const st = ST.get(last.id) || last.st;
  const wait = st === "offline" || st === "retry" || st === "sending";
  const queued = wait && queue().some((e) => e.id === last.id);
  const label = st === "done" ? T("osStripDone") : st === "nc" || st === "part" ? T("osStripNc") : st === "sending" ? T("osStripSending") : T("osStripWait");
  s.dataset.st = st;
  // повтор — иконка без слов; пока заказ уходит, кнопка «занята» (aria-busy) и не жмётся
  s.innerHTML = `<i class="ostrip-ic">${ic(STRIP_IC[st] || "dot")}</i><span><b>${esc(T("osOrder"))} <em>#${esc(last.no)}</em></b> · ${esc(label)}</span>${queued ? ib({ ic: "again", label: "lbl.oRetry", cls: "b-ghost ostrip-btn", busy: st === "sending", disabled: st === "sending" }) : ""}`;
  const b = $(".ostrip-btn", s);
  if (b) b.onclick = () => { ST.set(last.id, "sending"); paintStrip(); flush(true); };
}

let callTick = 0;
let calling = false; // состояние в модуле: корзина может перерисоваться посреди вызова
const callLeft = () => COOLDOWN - (Date.now() - Number(localStorage.getItem(CKEY) || 0));
function paintCall() {
  const D = $("#drawer");
  if (!D || !D.firstElementChild) return;
  let btn = $(".ocall-btn", D);
  if (!btn) {
    const ft = $(".ft", D);
    // ряд: [поле столика с ic-table][позвать бармена]; в корзине поле уже есть — переносим его, не пересоздаём
    const row = el("div", { class: "ocall" });
    if (ft) {
      const f = $(".tbl-f", ft) || $("#tbl", ft)?.closest("label") || $("#tbl", ft);
      if (f) { f.before(row); row.appendChild(f); } else ft.prepend(row);
    } else {
      // пустая корзина: свой подвал — подсказка и тот же ряд
      const wrap = el("div", { class: "ft ocall-ft" });
      wrap.innerHTML = `<p class="ocall-hint"></p>`;
      row.innerHTML = `<label class="b-field is-text tbl-f">${ic("table")}<input id="tblCall" maxlength="40" autocomplete="off" enterkeyhint="send"></label>`;
      wrap.appendChild(row);
      D.appendChild(wrap);
      const inp = $("#tblCall", wrap);
      inp.value = localStorage.getItem("stone.table") || "";
      inp.oninput = () => { localStorage.setItem("stone.table", inp.value.trim()); inp.closest(".b-field")?.classList.remove("is-error"); };
      inp.onkeydown = (e) => { if (e.key === "Enter") callBartender(); };
    }
    row.insertAdjacentHTML("beforeend", ib({ ic: "call", label: "lbl.callBartender", cls: "b-ghost ocall-btn" }) );
    btn = $(".ocall-btn", row);
    btn.insertAdjacentHTML("beforeend", `<i class="ocall-fill" aria-hidden="true"></i>`);
    btn.onclick = callBartender;
  }
  const hint = $(".ocall-hint", D);
  if (hint) hint.textContent = T("callHint");
  for (const inp of [$("#tbl", D), $("#tblCall", D)]) {
    if (!inp) continue;
    inp.placeholder = T("table");
    inp.setAttribute("aria-label", T("table"));
    const f = inp.closest(".b-field");
    if (f) f.title = T("table");
  }
  const left = callLeft();
  const icon = $(":scope > .ic use", btn);
  clearTimeout(callTick);
  btn.classList.toggle("is-wait", !calling && left > 0);
  if (calling) {
    btn.setAttribute("aria-busy", "true");
    btn.disabled = true;
    btn.removeAttribute("aria-disabled");
    setNum(btn, "");
    btn.classList.replace("b-ic-num", "b-ic");
    icon?.setAttribute("href", "#ic-call");
    setLabel(btn, "lbl.calling");
  } else if (left > 0) {
    // бармен уже идёт: галочка + секунды до следующего вызова; кнопка остаётся в фокусе и с подсказкой
    const sec = Math.ceil(left / 1000);
    btn.removeAttribute("aria-busy");
    btn.disabled = false;
    btn.setAttribute("aria-disabled", "true");
    btn.classList.replace("b-ic", "b-ic-num");
    icon?.setAttribute("href", "#ic-check");
    setNum(btn, String(sec));
    setLabel(btn, "lbl.callCooldown", { s: sec });
    $(".ocall-fill", btn).style.transform = `scaleX(${Math.max(0, left / COOLDOWN)})`;
    callTick = setTimeout(paintCall, 1000);
  } else {
    btn.removeAttribute("aria-busy");
    btn.removeAttribute("aria-disabled");
    btn.disabled = false;
    setNum(btn, "");
    btn.classList.replace("b-ic-num", "b-ic");
    icon?.setAttribute("href", "#ic-call");
    $(".ocall-fill", btn).style.transform = "scaleX(0)";
    setLabel(btn, "lbl.callBartender");
  }
}

async function callBartender() {
  const D = $("#drawer");
  const inp = $("#tbl", D) || $("#tblCall", D);
  const btn = $(".ocall-btn", D);
  if (calling) return;
  if (callLeft() > 0) { if (btn) showTip(btn); buzz(15); return; }
  const table = (inp?.value || "").trim();
  if (!table) {
    toast(T("callNoTable"));
    const f = inp?.closest(".b-field");
    if (inp) inp.focus();
    if (f) { f.classList.remove("is-error"); void f.offsetWidth; f.classList.add("is-error"); }
    buzz(30);
    return;
  }
  localStorage.setItem("stone.table", table);
  calling = true;
  paintCall();
  // вызов не ставим в очередь: «подойдите» через полчаса уже никому не нужно
  // один повтор с тем же id: если первый всё же дошёл, сервер не продублирует
  const body = { type: "call", id: `c${Date.now()}`, table, lang };
  let r = await post(body);
  if (r.kind === "retry" && r.reason !== "limit") { await new Promise((ok) => setTimeout(ok, 1500)); r = await post(body); }
  calling = false;
  // «бармен в курсе» — только когда сервер сказал, что упёрся лимит именно этого столика
  const tableLimit = r.reason === "limit" && r.scope === "table";
  if (r.kind === "done" || tableLimit) {
    localStorage.setItem(CKEY, String(Date.now()));
    buzz([10, 50, 10]);
    if (tableLimit) toast(T("callLimit"));
  } else if (r.reason === "limit") {
    // общий лимит с адреса: вызов не дошёл — честно просим подойти к бару, без «кулдауна»
    toast(T("callBusy"));
    buzz(40);
  } else {
    toast(T("callFail"));
    buzz(40);
  }
  paintCall();
}

// ——— корзина: фото в миниатюрах и итог в имени кнопки отправки ———
// Строки корзины идут в том же порядке, что api.getCart(). Холст app.js оставляем под фото:
// если картинка не загрузится, останется нарисованная миниатюра.
function decorateItems(D) {
  const cart = api.getCart?.() || [];
  D.querySelectorAll(".items .ci").forEach((row, i) => {
    if (row.querySelector(":scope > .oci-th")) return;
    const cv = row.querySelector(":scope > canvas");
    if (!cv) return;
    const th = el("span", { class: "oci-th" });
    cv.replaceWith(th);
    th.appendChild(cv);
    const c = cart[i];
    const it = c && c.kind !== "j" ? strainById(c.id) || PRODUCTS.find((p) => p.id === c.id) : null;
    if (it?.photo) {
      const img = el("img", { src: it.photo, alt: "", decoding: "async" });
      img.onerror = () => img.remove();
      th.appendChild(img);
    }
  });
  const send = $("#dOrder", D);
  const p = send?.querySelector(":scope > .b-num")?.firstChild?.textContent?.trim();
  if (send && p && send.dataset.lbl !== "lbl.oPlace") setLabel(send, "lbl.oPlace", { p });
}

function decorateDrawer() {
  const D = $("#drawer");
  if (!D || !D.firstElementChild) return;
  decorateItems(D);
  paintStrip();
  paintCall();
}

onReady(() => {
  const D = $("#drawer");
  // корзина перерисовывается целиком (innerHTML) — догоняем каждый рендер
  if (D) new MutationObserver(() => { if (!$(".ocall", D) && D.firstElementChild) decorateDrawer(); }).observe(D, { childList: true });
  decorateDrawer();
  // хвост с прошлого визита: заказ мог не уйти, если вкладку закрыли без сети
  for (const e of queue()) ST.set(e.id, "retry");
  if (queue().length) flush(true);
});
on("cart:changed", () => setTimeout(decorateDrawer, 0));
on("lang", () => { paintTicket(); decorateDrawer(); });
addEventListener("online", () => flush(true));
// заказ отправила соседняя вкладка — обновим статус и здесь
addEventListener("storage", (e) => {
  if (e.key !== LKEY) return;
  const last = load(LKEY, null);
  if (last?.id && ST.has(last.id) && /^(done|part|nc)$/.test(last.st) && ST.get(last.id) !== last.st) { ST.set(last.id, last.st); paintTicket(last.id); paintStrip(); }
});
addEventListener("offline", () => { for (const e of queue()) setStatus(e.id, e.no, "offline"); });
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && queue().length) flush(true); });
