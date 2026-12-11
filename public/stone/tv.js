// #tv — презентация меню на телевизор в баре, в духе «Phangan tour deck»:
// слайд на каждый сорт (имя во весь экран, ТГК, цена, эффекты, рейтинг смокеров),
// борды коктейлей/напитков/съедобного, слайд «Скрути свой» с QR, бегущая строка,
// часы, обратный отсчёт до полнолуния, полосы прогресса. Закончившееся (stock:false) пропускаем.
// Фон — рендер лаунжа GTR: заставка — во весь экран, остальные слайды — на его размытой тёмной копии.
// Шишка без фото — процедурная, с медленным наездом камеры в трихомы: кадр
// перерисовывается раз в ~1.2 с, а между кадрами его ведёт WAAPI-трансформация
// на компоновщике — даже пока главный поток занят отрисовкой, движение плавное.
// Управление: ← → листать, пробел — пауза, F — полный экран, L — язык, M — музыка, Esc — выход.
// Пульт — одна стеклянная планка из иконок (ui.js): имена только в aria-label/title.
//
// МУЗЫКА (решение владельца): бармен выбирает аудиофайл НА ЭТОМ устройстве. Файл лежит
// только в IndexedDB этого браузера (база "stone-tv", хранилище "music", ключ "track"),
// играет по кругу через blob:-адрес — ни один сетевой запрос его не несёт, на сайт он не
// попадает. Автовоспроизведение со звуком браузеры запрещают, поэтому после открытия ТВ
// большая кнопка ▶ ждёт одно касание. WebAudio AnalyserNode качает --beat (0..1) —
// неоновая рамка и логотип дышат в такт; при prefers-reduced-motion пульса нет.
// Кнопки музыки живут только в пульте #tv — гостевое меню их не видит.
import { STRAINS, PRODUCTS, COMMUNITY, EFFECTS, TERPS, TYPE_IC } from "./data.js";
import { lang, T, tr, $, el, extendLang, on, onReady, setLang, api, toast } from "./core.js";
import { ib, ic, lbl, setPressed, setLabel, showTip } from "./ui.js";
import { getModel, renderBud } from "./bud.js";
import { productArt } from "./art.js";
import { drawJoint, Smoke } from "./roll.js";
import { qrSvg, rollUrl, gtrMark } from "./qr.js";
import "./overrides.js";

extendLang({
  ru: {
    tvLive: "LIVE MENU", tvHit: "ХИТ НЕДЕЛИ", tvSat: "{n}% сатива", tvRev: "отзывов", tvPerG: "฿ / г", tvMacro: "МАКРО",
    tvMoonIn: "ПОЛНОЛУНИЕ ЧЕРЕЗ {n} ДН.", tvMoon0: "ПОЛНОЛУНИЕ СЕГОДНЯ", tvMoon1: "ПОЛНОЛУНИЕ ЗАВТРА",
    tvIntroK: "KOH PHANGAN · HAAD RIN · FULL MOON EDITION", tvIntroL: "Крафтовые шишки острова, коктейли и самый честный конструктор джойнтов. Меню — у тебя в телефоне: сканируй QR на столе.",
    tvIntroS: ["сортов", "коктейлей", "миксов"],
    tvQrK: "ИНТЕРАКТИВ · КОНСТРУКТОР ДЖОЙНТА", tvQrT: ["Скрути", "свой"], tvQrL: "Выбери сорта, бумагу, фильтр и топпинги — и смотри, как мы его крутим. Забираешь у бара.",
    tvQrSteps: ["Сканируй QR", "Собери микс", "Забери у бара"], tvQrScan: "Наведи камеру",
    tvBoard: { cocktails: "БАР · BUCKETS & CLASSICS", drinks: "БЕЗ ГРАДУСА · СВЕЖЕЕ", edibles: "НАКРЫВАЕТ ЧЕРЕЗ 45–90 МИНУТ", hash: "ГАШ · РОЗИН · КИФ", prerolls: "СКРУЧЕНО · ГОТОВО К ВЕЧЕРИНКЕ" },
    tvBoardT: { cocktails: "Коктейли", drinks: "Напитки", edibles: "Съедобное", hash: "Гаш и розин", prerolls: "Пре-роллы" },
    tvTick: ["Скрути свой — сканируй QR", "Вода на баре — бесплатно", "Не садись за руль байка", "20+"],
    tvPaused: "Пауза",
    tvMusicSaved: "Музыка сохранена только на этом устройстве", tvMusicTemp: "Не удалось сохранить на устройстве — играет до закрытия ТВ",
    tvMusicBad: "Это не аудиофайл", tvMusicErr: "Файл не воспроизводится", tvMusicGone: "Музыка удалена с этого устройства",
    // подписи пульта ТВ (title — с клавишей), имена кнопок музыки с названием трека
    "lbl.tvPrevT": "Назад (←)", "lbl.tvNextT": "Вперёд (→)", "lbl.tvPauseT": "Пауза (пробел)", "lbl.tvPlayT": "Продолжить (пробел)",
    "lbl.tvFullT": "Во весь экран (F)", "lbl.tvFullExitT": "Выйти из полного экрана (F)", "lbl.tvLangT": "Язык экрана: {v} (L)", "lbl.tvExitT": "Выход (Esc)",
    "lbl.tvMusicOff": "Включить музыку: {name}", "lbl.tvMusicOn": "Остановить музыку: {name}",
    "lbl.tvMusicOffT": "Включить музыку (M)", "lbl.tvMusicOnT": "Остановить музыку (M)",
    "lbl.tvMusicReplace": "Заменить музыку на этом устройстве", "lbl.tvMusicClearQ": "Нажмите ещё раз — музыка удалится с этого устройства",
  },
  en: {
    tvLive: "LIVE MENU", tvHit: "HIT OF THE WEEK", tvSat: "{n}% sativa", tvRev: "reviews", tvPerG: "฿ / g", tvMacro: "MACRO",
    tvMoonIn: "FULL MOON IN {n} DAYS", tvMoon0: "FULL MOON TONIGHT", tvMoon1: "FULL MOON TOMORROW",
    tvIntroK: "KOH PHANGAN · HAAD RIN · FULL MOON EDITION", tvIntroL: "Island craft flower, cocktails and the most honest joint builder on Phangan. The menu is on your phone: scan the QR on your table.",
    tvIntroS: ["strains", "cocktails", "mixes"],
    tvQrK: "INTERACTIVE · JOINT BUILDER", tvQrT: ["Roll", "your own"], tvQrL: "Pick strains, paper, filter and toppings — then watch us roll it. Pick it up at the bar.",
    tvQrSteps: ["Scan the QR", "Build your mix", "Grab it at the bar"], tvQrScan: "Point your camera",
    tvBoard: { cocktails: "BAR · BUCKETS & CLASSICS", drinks: "ZERO PROOF · FRESH", edibles: "KICKS IN AFTER 45–90 MINUTES", hash: "HASH · ROSIN · KIEF", prerolls: "PRE-ROLLED · PARTY READY" },
    tvBoardT: { cocktails: "Cocktails", drinks: "Drinks", edibles: "Edibles", hash: "Hash & rosin", prerolls: "Pre-rolls" },
    tvTick: ["Roll your own — scan the QR", "Water at the bar is free", "Don’t ride a scooter after", "20+"],
    tvPaused: "Paused",
    tvMusicSaved: "Music saved on this device only", tvMusicTemp: "Couldn’t save it on this device — it plays until the TV closes",
    tvMusicBad: "That’s not an audio file", tvMusicErr: "This file won’t play", tvMusicGone: "Music removed from this device",
    "lbl.tvPrevT": "Back (←)", "lbl.tvNextT": "Next (→)", "lbl.tvPauseT": "Pause (space)", "lbl.tvPlayT": "Resume (space)",
    "lbl.tvFullT": "Full screen (F)", "lbl.tvFullExitT": "Exit full screen (F)", "lbl.tvLangT": "Screen language: {v} (L)", "lbl.tvExitT": "Exit (Esc)",
    "lbl.tvMusicOff": "Play music: {name}", "lbl.tvMusicOn": "Stop music: {name}",
    "lbl.tvMusicOffT": "Play music (M)", "lbl.tvMusicOnT": "Stop music (M)",
    "lbl.tvMusicReplace": "Replace the music on this device", "lbl.tvMusicClearQ": "Tap again to remove the music from this device",
  },
});

const fmt = (s, o) => String(s).replace(/\{(\w+)\}/g, (_, k) => o[k] ?? "");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (u) => u * u * (3 - 2 * u);
const kfmt = (n) => (n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, "") + "k" : String(n));
const sold = (it) => it.stock === false;
// GTR-палитра: типы сортов — как в меню; борды — красный / неон / янтарь / серебро
const TYPE_C = { sativa: "#f5b83d", indica: "#ff5a4e", hybrid: "#d9dbe0" };
const CAT_C = { cocktails: "#ff3427", drinks: "#d9dbe0", edibles: "#f5a623", hash: "#f5b83d", prerolls: "#e5231b" };
const DUR = { intro: 9000, strain: 11000, board: 10000, qr: 12000 };
const FADE = 460;

// ——— полнолуние: средний синодический месяц от новолуния 06.01.2000 18:14 UTC (точность ± полдня) ———
function moonDays(now = Date.now()) {
  const SYN = 29.530588853, NEW0 = Date.UTC(2000, 0, 6, 18, 14) / 864e5;
  const d = now / 864e5;
  let full = NEW0 + Math.floor((d - NEW0) / SYN) * SYN + SYN / 2;
  if (full < d - 0.6) full += SYN;
  const day = (x) => Math.floor((x * 864e5 - new Date(x * 864e5).getTimezoneOffset() * 6e4) / 864e5);
  return day(full) - day(d);
}
const moonText = () => { const n = moonDays(); return n <= 0 ? T("tvMoon0") : n === 1 ? T("tvMoon1") : fmt(T("tvMoonIn"), { n }); };

// ——— плейлист ———
function chunk(items, max) {
  const pages = Math.ceil(items.length / max), per = Math.ceil(items.length / pages);
  return Array.from({ length: pages }, (_, i) => items.slice(i * per, (i + 1) * per));
}
function playlist() {
  const strains = STRAINS.filter((s) => !sold(s));
  const hit = strains.find((s) => s.hit);
  const order = hit ? [hit, ...strains.filter((s) => s !== hit)] : strains;
  const extras = [];
  for (const cat of ["cocktails", "drinks", "edibles", "hash", "prerolls"]) {
    const items = PRODUCTS.filter((p) => p.cat === cat && !sold(p));
    if (items.length) chunk(items, 6).forEach((page, i, all) => extras.push({ kind: "board", cat, items: page, page: i, pages: all.length }));
  }
  // «Скрути свой» — после каждых трёх бордов и в конце круга
  const withQr = [];
  extras.forEach((x, i) => { withQr.push(x); if (i % 3 === 2 && i < extras.length - 1) withQr.push({ kind: "qr" }); });
  const list = [{ kind: "intro" }];
  const step = order.length / Math.max(1, withQr.length);
  let j = 0;
  order.forEach((s, i) => {
    list.push({ kind: "strain", it: s, n: i + 1, of: order.length });
    while (j < withQr.length && (j + 1) * step <= i + 1 + 1e-6) list.push(withQr[j++]);
  });
  while (j < withQr.length) list.push(withQr[j++]);
  list.push({ kind: "qr" });
  return list.map((s) => ({ ...s, dur: DUR[s.kind] }));
}

// ——— камера процедурной шишки ———
// Два непрозрачных холста по очереди: следующий кадр рисуется в скрытый, затем
// проявляется поверх. Между кадрами — transform через Web Animations (компоновщик).
let quality = Math.min(1, devicePixelRatio || 1) * 0.85; // доля от CSS-пикселей; подстраивается между слайдами
let slowest = 0;
const Z_END = 10;
const ease5 = (u) => u * u * u * (u * (u * 6 - 15) + 10);
class BudCam {
  constructor(box, it, dur, color) {
    this.box = box; this.it = it; this.dur = dur; this.color = color;
    this.model = getModel(it);
    this.cv = [0, 1].map(() => box.appendChild(el("canvas", { class: "tv-cam" })));
    const P = [[-0.06, -0.12], [0.07, -0.05], [-0.03, 0.05], [0.05, -0.15], [-0.08, -0.03], [0.02, -0.08]];
    this.u = P[(it.bud.seed || 0) % P.length];
    this.k = 0; this.z = 1; this.dead = false; this.interval = 1200; this.renders = [];
  }
  measure() {
    const r = this.box.getBoundingClientRect();
    this.W = Math.max(50, r.width); this.H = Math.max(50, r.height);
    this.S0 = Math.min(this.H * 0.68, this.W * 0.8);
    this.q = quality;
  }
  cam(t) {
    const u = clamp(t / this.dur, 0, 1);
    const ez = 0.07 * u + 0.93 * ease5(clamp((u - 0.2) / 0.74, 0, 1));
    const S = this.S0 * Math.exp(Math.log(Z_END) * ez);
    const c0x = this.W * 0.56, c0y = this.H * 0.53;
    const p0x = c0x + this.u[0] * this.S0, p0y = c0y + this.u[1] * this.S0;
    const m = smooth(clamp((u - 0.1) * 1.6, 0, 1));
    const px = p0x + (this.W * 0.5 - p0x) * m, py = p0y + (this.H * 0.48 - p0y) * m;
    return { S, cx: px - this.u[0] * S, cy: py - this.u[1] * S };
  }
  // CSS-преобразование, которое превращает кадр, снятый камерой a, в вид камеры b
  rel(a, b) { const k = b.S / a.S; return `translate(${(b.cx - k * a.cx).toFixed(2)}px, ${(b.cy - k * a.cy).toFixed(2)}px) scale(${k.toFixed(5)})`; }
  render(i, t) {
    if (this.dead) return;
    const c = this.cv[i], cam = this.cam(t), q = this.q;
    const w = Math.round(this.W * q), h = Math.round(this.H * q);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const g = c.getContext("2d");
    // непрозрачный фон — иначе при наплыве кадров края шишки двоятся
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = "#0a0b0d"; g.fillRect(0, 0, w, h);
    const gr = g.createRadialGradient(w * 0.55, h * 0.48, 0, w * 0.55, h * 0.48, Math.max(w, h) * 0.62);
    gr.addColorStop(0, this.color + "26"); gr.addColorStop(1, "#0a0b0d00");
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const t0 = performance.now();
    renderBud(g, this.model, { cx: cam.cx * q, cy: cam.cy * q, S: cam.S * q, w, h, lamp: "studio", shadow: true });
    const vg = g.createRadialGradient(w * 0.55, h * 0.5, Math.min(w, h) * 0.28, w * 0.55, h * 0.5, Math.max(w, h) * 0.75);
    vg.addColorStop(0, "rgba(10,11,13,0)"); vg.addColorStop(1, "rgba(10,11,13,0.62)");
    g.fillStyle = vg; g.fillRect(0, 0, w, h);
    const ms = performance.now() - t0;
    slowest = Math.max(slowest, ms);
    this.renders.push(ms);
    // кадр не успевает — растягиваем интервал (но не дольше 2.4 с)
    this.interval = clamp(FADE + 140 + Math.max(...this.renders.slice(-3)) * 1.25, 850, 2400);
    c._cam = cam; c._t = t;
  }
  reveal(i, now, instant) {
    if (this.dead) return;
    const c = this.cv[i];
    c.getAnimations().forEach((a) => a.cancel());
    c.style.zIndex = String(++this.z);
    const life = this.interval * 2.4 + FADE;
    const frames = [];
    for (let s = 0; s <= 8; s++) frames.push({ transform: this.rel(c._cam, this.cam(now + (life * s) / 8)), offset: s / 8 });
    this.anims = [c.animate(frames, { duration: life, easing: "linear", fill: "forwards" })];
    if (instant) c.style.opacity = "1";
    else { c.style.opacity = "0"; this.anims.push(c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE, easing: "ease-in-out", fill: "forwards" })); }
    this.front = i;
    this.shownAt = now;
    this.nextAt = now + this.interval;
    this.pending = null;
    const zoom = this.cam(now).S / this.S0;
    this.onZoom && this.onZoom(zoom);
  }
  // первый кадр — заранее, пока на экране ещё предыдущий слайд; движение — с показа
  prime() { this.measure(); this.render(0, 0); this.cv[0].style.opacity = "1"; }
  begin() { this.reveal(0, 0, true); }
  // зовётся из общего таймера ТВ с временем слайда
  tick(now) {
    if (this.dead || this.front == null) return;
    const back = 1 - this.front;
    // рисуем следующий кадр, когда текущий уже проявился (нижний холст свободен)
    if (this.pending == null && now >= this.shownAt + FADE + 60) {
      this.pending = this.nextAt;
      this.render(back, this.nextAt);
      return;
    }
    if (this.pending != null && now >= this.pending) this.reveal(back, now);
  }
  // экран сменил размер (полный экран, поворот) — перемеряем и сразу кладём новый кадр поверх
  resize(now) {
    if (this.dead || this.front == null) return;
    this.measure();
    const back = 1 - this.front;
    this.render(back, now);
    this.reveal(back, now, true);
  }
  pause() { this.box.getAnimations({ subtree: true }).forEach((a) => a.pause()); }
  play() { this.box.getAnimations({ subtree: true }).forEach((a) => a.play()); }
  destroy() { this.dead = true; this.cv.forEach((c) => { c.getAnimations().forEach((a) => a.cancel()); c.width = c.height = 0; }); }
}

// ——— разметка слайдов ———
function nameLines(name) {
  const w = name.split(" ");
  if (w.length < 2) return [name];
  let best = null;
  for (let i = 1; i < w.length; i++) {
    const a = w.slice(0, i).join(" "), b = w.slice(i).join(" ");
    const s = Math.max(a.length, b.length);
    if (!best || s < best.s) best = { s, l: [a, b] };
  }
  return best.l;
}
// рендер лаунжа GTR — фон заставки во весь экран (затемнён градиентами в tv.css); остальные слайды
// лежат на его размытой тёмной копии (.tv-bg)
const ROOM = `<div class="tv-room" aria-hidden="true"></div>`;

function strainHTML(s) {
  const it = s.it, c = COMMUNITY[it.id];
  const terps = Object.entries(it.terps).sort((a, b) => b[1] - a[1]).slice(0, 3);
  return `<div class="tv-big">${esc(T(it.type))}</div>
    <div class="tv-vis${it.photo ? " ph" : ""}"><div class="tv-hud">${ic("viewfinder")}<span class="tv-zoom mono"></span></div></div>
    <div class="tv-tx">
      ${it.hit ? `<div class="tv-hitb">${ic("hits")}${esc(T("tvHit"))}</div>` : ""}
      <div class="tv-k mono"><b>${String(s.n).padStart(2, "0")}</b> / ${String(s.of).padStart(2, "0")} · <em>${ic(TYPE_IC[it.type])}${esc(T(it.type))}</em> · ${esc(tr(it.origin))}</div>
      <h2 class="tv-nm">${nameLines(it.name).map((l) => `<span class="ln"><span>${esc(l)}</span></span>`).join("")}</h2>
      <div class="tv-row">
        <div class="tv-price"><b>${it.price}</b><small>${esc(T("tvPerG"))}</small></div>
        <div class="tv-stat"><small>${ic("thc")}${esc(T("thc"))}</small><b>${it.thc}%</b></div>
        <div class="tv-stat"><small>${ic("cbd")}${esc(T("cbd"))}</small><b>${it.cbd}%</b></div>
        ${c ? `<div class="tv-stat tv-comm"><small>${ic("star", "is-filled")}${esc(kfmt(c.reviews))} ${esc(T("tvRev"))}</small><b>${c.rating.toFixed(1)}</b></div>` : ""}
      </div>
      <div class="tv-spec"><span>${esc(T("indica"))}</span><i><b style="left:${it.sativa}%"></b></i><span>${esc(fmt(T("tvSat"), { n: it.sativa }))}</span></div>
      <div class="tv-fx">${it.effects.map((e) => `<span>${ic(EFFECTS[e].ic)}${esc(EFFECTS[e][lang])}</span>`).join("")}</div>
      <div class="tv-fl">${ic("taste")}<span>${esc(tr(it.flavor))}</span></div>
      <div class="tv-terps">${terps.map(([k, v]) => `<span style="--c:${TERPS[k].color};--v:${v}"><i></i>${esc(TERPS[k][lang])}</span>`).join("")}</div>
      ${c ? `<p class="tv-say">«${esc(tr(c.say))}»</p>` : ""}
    </div>`;
}

function boardHTML(s) {
  const n = s.items.length;
  return `<div class="tv-big">${esc(T("tvBoardT")[s.cat])}</div>
    <div class="tv-btop">
      <div class="tv-k mono">${esc(T("tvBoard")[s.cat])}${s.pages > 1 ? ` · ${s.page + 1}/${s.pages}` : ""}</div>
      <h2 class="tv-bt">${esc(T("tvBoardT")[s.cat])}</h2>
    </div>
    <div class="tv-grid n${n}">${s.items.map((p, i) => `<div class="tv-item" style="--i:${i}">
      <div class="tv-art">${p.photo ? `<img src="${esc(p.photo)}" alt="" decoding="async">` : `<canvas data-art="${esc(p.id)}"></canvas>`}</div>
      <div class="tv-in"><b>${esc(p.name)}</b><small>${esc(tr(p.desc).split(/(?<=[.!?])\s/)[0])}</small></div>
      <div class="tv-ip mono">${p.price}<small> ฿${p.unit ? " / " + esc(lang === "ru" ? "г" : "g") : ""}</small></div>
    </div>`).join("")}</div>`;
}

function introHTML() {
  const st = STRAINS.filter((x) => !sold(x)).length, ck = PRODUCTS.filter((p) => p.cat === "cocktails" && !sold(p)).length;
  const s = T("tvIntroS");
  return `${ROOM}
    <div class="tv-tx tv-itx">
      <div class="tv-k mono">${esc(T("tvIntroK"))}</div>
      <h2 class="tv-mega"><span class="ln"><span class="g">Stone</span></span><span class="ln"><span class="o">Shop</span></span></h2>
      <p class="tv-lead">${esc(T("tvIntroL"))}</p>
      <div class="tv-irow"><div><b>${st}</b><small>${esc(s[0])}</small></div><div><b>${ck}</b><small>${esc(s[1])}</small></div><div><b>${ic("infinite")}</b><small>${esc(s[2])}</small></div><div class="tv-im"><b>${ic("moon-full")}</b><small>${esc(moonText())}</small></div></div>
    </div>`;
}

function qrHTML() {
  const st = T("tvQrSteps");
  return `<div class="tv-big">${esc(T("tvQrT").join(" "))}</div>
    <canvas class="tv-joint"></canvas>
    <div class="tv-tx tv-qtx">
      <div class="tv-k mono">${esc(T("tvQrK"))}</div>
      <h2 class="tv-mega q"><span class="ln"><span>${esc(T("tvQrT")[0])}</span></span><span class="ln"><span class="g">${esc(T("tvQrT")[1])}</span></span></h2>
      <p class="tv-lead">${esc(T("tvQrL"))}</p>
      <ol class="tv-steps">${st.map((x, i) => `<li><b>0${i + 1}</b>${esc(x)}</li>`).join("")}</ol>
    </div>
    <div class="tv-qrw"><div class="tv-qrbox"></div><span class="tv-qrcap">${ic("phone")}${esc(T("tvQrScan"))}</span><span class="tv-qrurl mono">${esc(rollUrl().replace(/^https?:\/\//, ""))}</span></div>`;
}

// ——— состояние ТВ ———
let root = null, list = [], idx = 0, cur = null, nxt = null, paused = false, timer = 0, clockT = 0, idleT = 0, wake = null, langAtOpen = null, focusBack = null;
const clk = { t0: 0, off: 0, pAt: 0 };
const slideNow = () => (paused ? clk.pAt : performance.now()) - clk.t0 - clk.off;
const LKEY = "stone.tvLang", GKEY = "stone.lang";
const tvLang = () => { try { return localStorage.getItem(LKEY) || "auto"; } catch { return "auto"; } };
// Язык экрана ТВ (авто RU↔EN или L) — только на время показа. core.setLang запоминает язык в stone.lang,
// а это язык гостевого меню на этом устройстве: после перезагрузки на #tv и выхода меню осталось бы
// на языке ТВ. Поэтому запись гостя возвращаем как была (в том числе «не выбран»).
function tvSetLang(l) {
  let keep = null;
  try { keep = localStorage.getItem(GKEY); } catch {}
  setLang(l);
  try { if (keep == null) localStorage.removeItem(GKEY); else localStorage.setItem(GKEY, keep); } catch {}
}

function buildSlide(s) {
  const node = el("section", { class: `tv-slide tv-${s.kind}` });
  const color = s.kind === "strain" ? TYPE_C[s.it.type] : s.kind === "board" ? CAT_C[s.cat] : s.kind === "qr" ? "#ff3427" : "#e5231b";
  node.style.setProperty("--tc", color);
  node.innerHTML = s.kind === "strain" ? strainHTML(s) : s.kind === "board" ? boardHTML(s) : s.kind === "qr" ? qrHTML() : introHTML();
  const obj = { s, node, color, live: [], kill: [] };
  return obj;
}

// подготовка в DOM (скрыто): подгон имени, первый кадр шишки, картинки
async function prepare(o) {
  const { s, node } = o;
  node.classList.add("pre");
  $(".tv-slides", root).appendChild(node);
  fitName(node);
  if (s.kind === "strain") {
    const vis = $(".tv-vis", node);
    let img = null;
    if (s.it.photo) {
      img = el("img", { src: s.it.photoFull || s.it.photo, alt: "", decoding: "async" });
      vis.prepend(img);
      try { await img.decode(); } catch {}
      // снимок не доехал (офлайн, обрыв) — вместо битой картинки процедурная камера
      if (!img.naturalWidth) { img.remove(); img = null; } else o.img = img;
    }
    if (!img) {
      const cam = new BudCam(vis, s.it, s.dur, o.color);
      const z = $(".tv-zoom", node);
      cam.onZoom = (k) => (z.textContent = `${T("tvMacro")} ×${k.toFixed(1)}`);
      cam.prime();
      o.cam = cam;
    }
  }
  if (s.kind === "board") {
    node.querySelectorAll("canvas[data-art]").forEach((c) => {
      const p = PRODUCTS.find((x) => x.id === c.dataset.art);
      const src = productArt(p, 480);
      c.width = src.width; c.height = src.height;
      c.getContext("2d").drawImage(src, 0, 0);
    });
    await Promise.all([...node.querySelectorAll("img")].map((i) => i.decode().catch(() => {})));
  }
  if (s.kind === "qr") {
    const box = $(".tv-qrbox", node);
    // кодировщик не загрузился (сеть) — слайд остаётся, вместо кода крупная ссылка; следующий круг попробует снова
    try { box.innerHTML = await qrSvg(rollUrl(), { ecl: "M", margin: 2, fg: "#0a0b0d", bg: "#ffffff" }); }
    catch (e) { console.warn(e); box.classList.add("off"); box.innerHTML = `${ic("offline")}<b class="mono">${esc(rollUrl().replace(/^https?:\/\//, ""))}</b>`; }
  }
  return o;
}

// подгон крупных заголовков: имя — в колонку текста, мега/доска — до края экрана
function fitName(node) {
  const W = node.getBoundingClientRect();
  const pad = Math.max(16, W.width * 0.03);
  node.querySelectorAll(".tv-nm, .tv-mega, .tv-bt").forEach((h) => {
    h.style.fontSize = "";
    const base = parseFloat(getComputedStyle(h).fontSize);
    const avail = h.classList.contains("tv-nm") ? $(".tv-tx", node).getBoundingClientRect().width * 0.98 : W.right - h.getBoundingClientRect().left - pad;
    const spans = [...h.querySelectorAll(".ln > span")];
    let widest;
    if (spans.length) widest = Math.max(...spans.map((x) => x.getBoundingClientRect().width));
    else { const rg = document.createRange(); rg.selectNodeContents(h); widest = rg.getBoundingClientRect().width; }
    if (widest > avail) h.style.fontSize = `${Math.max(base * 0.45, base * (avail / widest))}px`;
  });
}

// живые части слайда стартуют, когда он на экране
function start(o) {
  const { s, node } = o;
  o.cam && o.cam.begin();
  if (o.img) {
    const a = o.img.animate([{ transform: "scale(1.06) translate(0, 0)" }, { transform: "scale(1.34) translate(-3.5%, -2.5%)" }], { duration: s.dur + 1500, easing: "cubic-bezier(.45,0,.55,1)", fill: "forwards" });
    o.live.push(a);
  }
  const room = $(".tv-room", node);
  if (room && !matchMedia("(prefers-reduced-motion: reduce)").matches) o.live.push(room.animate([{ transform: "scale(1.04) translate(0, 0)" }, { transform: "scale(1.12) translate(-1.5%, -1%)" }], { duration: s.dur + 1500, easing: "ease-in-out", fill: "forwards" }));
  if (s.kind === "qr") o.kill.push(jointLoop($(".tv-joint", node)));
}

function jointLoop(cv) {
  const smoke = new Smoke(120);
  // как витрина сайта: непрозрачная бумага и картонный «W» (не «пробирка»)
  const spec = { method: "cone", size: "ks", paper: "brown", filter: "crutch", strains: [{ id: "gelato-41", g: 0.5 }, { id: "super-lemon-haze", g: 0.5 }], addons: [], toppings: ["gold"] };
  let last = performance.now(), raf = 0, dead = false;
  const loop = (now) => {
    if (dead || !cv.isConnected) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const r = cv.getBoundingClientRect();
    const dpr = Math.min(1.5, devicePixelRatio || 1);
    if (cv.width !== Math.round(r.width * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
    const g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, r.width, r.height);
    const k = Math.min((r.width * 0.8) / 125, (r.height * 0.34) / 12);
    const t = now / 1000, ang = -0.42 + Math.sin(t * 0.5) * 0.05;
    const x = r.width * 0.5, y = r.height * 0.56 + Math.sin(t * 0.8) * 6;
    const G = drawJoint(g, spec, { x, y, k, angle: ang, appear: 1, time: t, burn: 0.14, ash: 0.7 });
    const tip = G.len / 2 - G.len * 0.0864 + G.r1 * 0.5;
    if (!paused) {
      const tx = x + Math.cos(ang) * tip, ty = y + Math.sin(ang) * tip;
      smoke.wisp(tx + (Math.random() - 0.5) * 0.6, ty);
      if (Math.random() < 0.12) smoke.emit(tx, ty, 1, Math.min(0.7, k * 0.22));
    }
    smoke.step(paused ? 0 : dt); smoke.draw(g);
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  return () => { dead = true; cancelAnimationFrame(raf); };
}

function destroy(o) {
  if (!o || !o.node) return;
  o.cam && o.cam.destroy();
  o.live.forEach((a) => a.cancel());
  o.kill.forEach((f) => f());
  o.node.remove();
}

// ——— показ ———
let busy = false;
async function go(i, dir = 1) {
  if (!root || busy) return;
  busy = true;
  try {
    const wrapped = i >= list.length;
    if (wrapped && tvLang() === "auto") { tvSetLang(lang === "ru" ? "en" : "ru"); }
    if (wrapped || i < 0) list = playlist();
    idx = ((i % list.length) + list.length) % list.length;
    const s = list[idx];
    let o = nxt && nxt.node && nxt.s === s ? nxt : null;
    if (!o) { destroy(nxt); nxt = null; adapt(); o = await prepare(buildSlide(s)); }
    nxt = null;
    if (!root) return destroy(o);
    const prev = cur;
    cur = o;
    clk.t0 = performance.now(); clk.off = 0; clk.pAt = clk.t0;
    o.node.classList.remove("pre");
    o.node.classList.toggle("back", dir < 0);
    void o.node.offsetWidth;
    o.node.classList.add("on");
    root.style.setProperty("--tc", o.color);
    root.classList.toggle("room", s.kind === "intro");
    if (prev) { prev.node.classList.remove("on"); prev.node.classList.add("off"); setTimeout(() => destroy(prev), 1300); }
    start(o);
    setTimeout(() => o.node.classList.add("lit"), 1250);
    if (paused) { o.cam && o.cam.pause(); o.live.forEach((a) => a.pause()); }
    paintBars();
    // следующий слайд готовим заранее — в середине показа текущего
    setTimeout(() => preloadNext(o), Math.min(4000, s.dur * 0.35));
  } finally { busy = false; }
}
// качество кадра — раз на слайд, по самому медленному кадру прошлых шишек
function adapt() {
  if (!slowest) return;
  quality = clamp(slowest > 650 ? quality * 0.85 : slowest < 220 ? quality * 1.08 : quality, 0.5, Math.min(1.5, devicePixelRatio || 1));
  slowest = 0;
}
async function preloadNext(o) {
  if (!root || cur !== o || nxt) return;
  const i = idx + 1;
  if (i >= list.length) return; // новый круг собираем при переходе (язык/наличие)
  const s = list[i];
  nxt = { s, pending: true };
  adapt();
  let p;
  try { p = await prepare(buildSlide(s)); } catch (e) { console.warn(e); if (nxt?.s === s) nxt = null; return; }
  if (!root || cur !== o || nxt?.s !== s) return destroy(p);
  nxt = p;
}

// смена размера окна: подгоняем текущий слайд, следующий собираем заново
let rzT = 0;
function onResize() {
  clearTimeout(rzT);
  rzT = setTimeout(() => {
    if (!root || !cur) return;
    fitName(cur.node);
    if (cur.cam) { cur.cam.resize(slideNow()); paused && cur.cam.pause(); }
    destroy(nxt?.node ? nxt : null); nxt = null;
    const o = cur;
    setTimeout(() => preloadNext(o), 1200);
  }, 240);
}

function loop() {
  if (!root || !cur || busy) return;
  const now = slideNow();
  cur.cam && !paused && cur.cam.tick(now);
  if (!paused && now >= cur.s.dur) go(idx + 1).catch((e) => console.warn(e));
}

function paintBars() {
  const b = $(".tv-bars", root);
  if (b.children.length !== list.length) b.innerHTML = list.map(() => "<i></i>").join("");
  const i = Math.min(idx, list.length - 1);
  [...b.children].forEach((x, k) => { x.className = k < i ? "done" : ""; });
  const c = b.children[i];
  void c.offsetWidth;
  c.style.setProperty("--d", `${list[i].dur}ms`);
  c.className = "on";
  $(".tv-cnt", root).innerHTML = `<b>${String(i + 1).padStart(2, "0")}</b> / ${String(list.length).padStart(2, "0")}`;
}

function setPaused(p) {
  if (!cur || paused === p) return;
  paused = p;
  if (p) { clk.pAt = performance.now(); cur.cam && cur.cam.pause(); cur.live.forEach((a) => a.pause()); }
  else { clk.off += performance.now() - clk.pAt; cur.cam && cur.cam.play(); cur.live.forEach((a) => a.play()); }
  root.classList.toggle("paused", p);
  syncTitles();
  wakeUi();
}

// ——— обвязка: шапка, часы, бегущая строка, пульт ———
const langName = (ln) => (ln === "auto" ? lbl("tvLangAuto") : ln.toUpperCase());
function chrome() {
  // перерисовка пульта (язык) не должна терять фокус клавиатуры
  const had = document.activeElement?.closest?.(".tv-ctl [data-c]")?.dataset.c;
  $(".tv-top", root).innerHTML = `<div class="tv-logo">${gtrMark("tv-mark")}<span class="tv-logo-t"><b>Stone</b> Shop<small>BY GTR</small></span></div>
    <span class="tv-live mono"><i></i>${esc(T("tvLive"))}</span><span class="tv-moonp mono">${ic("moon-full")}${esc(moonText())}</span>
    <div class="tv-sp"></div><div class="tv-clock"><b class="mono"></b><small class="mono"></small></div>`;
  const ln = tvLang(), full = !!document.fullscreenElement;
  // пульт как в макете: назад · пауза · вперёд | экран · язык · выход | музыка этого устройства
  $(".tv-ctl", root).innerHTML =
    ib({ ic: "back", label: "tvPrev", title: "tvPrevT", attrs: { "data-c": "prev" } }) +
    ib({ ic: "pause", icOn: "play", label: "tvPause", labelOn: "tvPlay", title: paused ? "tvPlayT" : "tvPauseT", pressed: paused, attrs: { "data-c": "pause" } }) +
    ib({ ic: "next", label: "tvNext", title: "tvNextT", attrs: { "data-c": "next" } }) +
    `<span class="tv-vsep" aria-hidden="true"></span>` +
    ib({ ic: "fullscreen", label: "tvFullscreen", labelOn: "tvFullscreenExit", title: full ? "tvFullExitT" : "tvFullT", pressed: full, cls: "b-toggle", attrs: { "data-c": "full" } }) +
    ib({ ic: "lang", label: "tvLang", vars: { v: langName(ln) }, title: "tvLangT", cls: ln === "auto" ? "tv-auto" : "", attrs: { "data-c": "lang" } }) +
    ib({ ic: "exit", label: "tvExit", title: "tvExitT", attrs: { "data-c": "exit" } }) +
    `<span class="tv-vsep" aria-hidden="true"></span><span class="tv-mus"></span>`;
  $(".tv-ctl", root).onclick = (e) => { const b = e.target.closest("[data-c]"); if (!b) return; e.stopPropagation(); act(b.dataset.c, b); };
  $(".tv-pause", root).innerHTML = `${ic("pause")}<span>${esc(T("tvPaused"))}</span>`;
  paintMusic();
  if (had) $(`.tv-ctl [data-c="${had}"]`, root)?.focus({ preventScroll: true });
  ticker();
  clock();
}
// title кнопок-переключателей: со своей клавишей в обоих состояниях
function syncTitles() {
  if (!root) return;
  const p = $('[data-c="pause"]', root), f = $('[data-c="full"]', root), m = $('[data-c="mplay"]', root);
  if (p) { p.dataset.lblTitle = paused ? "lbl.tvPlayT" : "lbl.tvPauseT"; setPressed(p, paused); }
  if (f) { const full = !!document.fullscreenElement; f.dataset.lblTitle = full ? "lbl.tvFullExitT" : "lbl.tvFullT"; setPressed(f, full); }
  if (m) { m.dataset.lblTitle = mus.on ? "lbl.tvMusicOnT" : "lbl.tvMusicOffT"; setPressed(m, mus.on); }
}
function ticker() {
  const it = STRAINS.filter((s) => !sold(s)).map((s) => `${esc(s.name)} <b>${s.price}฿</b>`);
  const pr = PRODUCTS.filter((p) => ["cocktails", "edibles"].includes(p.cat) && !sold(p)).slice(0, 6).map((p) => `${esc(p.name)} <b>${p.price}฿</b>`);
  const parts = [];
  it.forEach((x, i) => { parts.push(x); if (i % 4 === 3) parts.push(`<u>${esc(T("tvTick")[(i / 4) % T("tvTick").length | 0])}</u>`); });
  parts.push(...pr, `<u>${esc(moonText())}</u>`);
  const sep = `<em>${ic("spark")}</em>`;
  const line = parts.map((x) => `<span>${x}</span>${sep}`).join("");
  const t = $(".tv-tick", root);
  t.innerHTML = `<div class="tv-tickin">${line}${line}</div>`;
  t.firstChild.style.animationDuration = `${Math.max(40, parts.length * 4.2)}s`;
}
function clock() {
  clearTimeout(clockT);
  if (!root) return;
  const d = new Date();
  const loc = lang === "ru" ? "ru-RU" : "en-GB";
  $(".tv-clock b", root).innerHTML = `${String(d.getHours()).padStart(2, "0")}<i>:</i>${String(d.getMinutes()).padStart(2, "0")}`;
  $(".tv-clock small", root).textContent = d.toLocaleDateString(loc, { weekday: "short", day: "numeric", month: "short" }).replace(/\./g, "").toUpperCase();
  clockT = setTimeout(clock, 1000 - (Date.now() % 1000) + 20);
}

function act(c, btn) {
  if (c === "next") go(idx + 1, 1);
  else if (c === "prev") go(idx - 1, -1);
  else if (c === "pause") setPaused(!paused);
  else if (c === "full") toggleFull();
  else if (c === "lang") {
    const order = ["auto", "ru", "en"], n = order[(order.indexOf(tvLang()) + 1) % 3];
    try { localStorage.setItem(LKEY, n); } catch {}
    if (n !== "auto" && n !== lang) tvSetLang(n); else chrome();
    // значок языка один на все режимы — подсказка показывает, что выбрано
    const b = $('[data-c="lang"]', root);
    if (b) showTip(b);
  } else if (c === "exit") leave();
  else if (c === "mpick") pickMusic();
  else if (c === "mplay") toggleMusic(true);
  else if (c === "mdel") clearMusic(btn);
  wakeUi();
}
function toggleFull() {
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  else document.documentElement.requestFullscreen?.({ navigationUI: "hide" }).catch(() => {});
}
function keys(e) {
  if (!root || e.metaKey || e.ctrlKey || e.altKey) return;
  // пробел/Enter на кнопке пульта — это нажатие самой кнопки, а не горячая клавиша ТВ
  if ((e.key === " " || e.key === "Enter") && e.target instanceof Element && e.target.closest(".tv-ctl, .tv-mstart")) return;
  if (e.target instanceof HTMLInputElement) return; // ползунок громкости — свои стрелки
  const k = e.key;
  if (k === "ArrowRight" || k === "PageDown") act("next");
  else if (k === "ArrowLeft" || k === "PageUp") act("prev");
  else if (k === " " || k === "k" || k === "K") act("pause");
  else if (k === "f" || k === "F") act("full");
  else if (k === "l" || k === "L") act("lang");
  else if ((k === "m" || k === "M") && mus.url) toggleMusic(true);
  else if (k === "Escape" && !document.fullscreenElement) act("exit");
  else return;
  e.preventDefault();
  e.stopPropagation();
}
// курсор и панель прячутся, пока мышь не шевелится (но не из-под фокуса клавиатуры)
const kbFocus = () => { const a = document.activeElement; return !!(a && root && root.contains(a) && a.closest(".tv-ctl") && a.matches(":focus-visible")); };
function wakeUi() {
  if (!root) return;
  root.classList.remove("idle");
  clearTimeout(idleT);
  idleT = setTimeout(() => root && !paused && !kbFocus() && root.classList.add("idle"), 2600);
}
let sx = null;
function bindTouch() {
  root.addEventListener("touchstart", (e) => (sx = e.touches[0].clientX), { passive: true });
  root.addEventListener("touchend", (e) => {
    if (sx == null) return;
    const dx = e.changedTouches[0].clientX - sx; sx = null;
    if (Math.abs(dx) > 50 && !(e.target instanceof Element && e.target.closest(".tv-ctl"))) act(dx < 0 ? "next" : "prev"); else wakeUi();
  });
  root.addEventListener("mousemove", wakeUi);
  // двойной клик по экрану — полный экран; по кнопкам пульта — нет (быстрое «вперёд-вперёд»)
  root.addEventListener("dblclick", (e) => { if (!(e.target instanceof Element && e.target.closest(".tv-ctl, .tv-mstart"))) toggleFull(); });
  root.addEventListener("focusin", wakeUi);
  // музыка заиграла сама (автозапуск разрешён) — пульс подключаем с первым касанием
  root.addEventListener("pointerdown", () => { if (mus.on && !mus.src) graph(true); }, { capture: true, passive: true });
}
function onFull() { if (root) { syncTitles(); onResize(); } }

async function wakeLock() {
  try { if (!wake && navigator.wakeLock) { wake = await navigator.wakeLock.request("screen"); wake.addEventListener("release", () => (wake = null)); } } catch { wake = null; }
}
function onVis() { if (root && document.visibilityState === "visible") wakeLock(); }

// ——— музыка этого устройства ———
const MDB = "stone-tv", MST = "music", MKEY = "track", VKEY = "stone.tvVol";
const AUDIO_EXT = /\.(mp3|m4a|aac|mp4|oga|ogg|opus|wav|flac|webm|weba)$/i;
const mus = { audio: null, url: "", name: "", on: false, need: false, ctx: null, an: null, src: null, data: null, raf: 0, lvl: 0, avg: 0, peak: 0, last: 0, armT: 0, seq: 0 };
const rmq = matchMedia("(prefers-reduced-motion: reduce)");

function idb() {
  return new Promise((res, rej) => {
    if (!window.indexedDB) return rej(new Error("no indexedDB"));
    const r = indexedDB.open(MDB, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(MST)) r.result.createObjectStore(MST); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error("indexedDB blocked"));
  });
}
async function idbDo(mode, fn) {
  const db = await idb();
  try {
    return await new Promise((res, rej) => {
      const tx = db.transaction(MST, mode), q = fn(tx.objectStore(MST));
      tx.oncomplete = () => res(q ? q.result : undefined);
      tx.onerror = tx.onabort = () => rej(tx.error || new Error("transaction aborted"));
    });
  } finally { db.close(); }
}
const trackGet = () => idbDo("readonly", (s) => s.get(MKEY));
const trackPut = (rec) => idbDo("readwrite", (s) => s.put(rec, MKEY));
const trackDel = () => idbDo("readwrite", (s) => s.delete(MKEY));

const vol = () => { try { const v = parseFloat(localStorage.getItem(VKEY)); return Number.isFinite(v) ? clamp(v, 0, 1) : 0.8; } catch { return 0.8; } };
function audioEl() {
  if (mus.audio) return mus.audio;
  const a = document.createElement("audio");
  a.loop = true; a.preload = "auto"; a.volume = vol();
  a.addEventListener("play", () => { mus.on = true; mus.need = false; hideStart(); syncTitles(); beat(); });
  a.addEventListener("pause", () => { mus.on = false; syncTitles(); });
  a.addEventListener("error", () => { if (mus.url) { mus.on = false; syncTitles(); toast(T("tvMusicErr")); } });
  mus.audio = a;
  return a;
}
function setTrack(blob, name) {
  const a = audioEl();
  if (mus.url) URL.revokeObjectURL(mus.url);
  mus.url = URL.createObjectURL(blob); // blob: — живёт только в этой вкладке, по сети не ходит
  mus.name = String(name || "").slice(0, 120);
  a.src = mus.url;
}
// граф WebAudio: элемент → анализатор → выход. Только с запущенным контекстом:
// подключённый к спящему контексту элемент молчал бы.
function graph(gesture) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || !mus.audio) return;
  try {
    if (!mus.ctx) mus.ctx = new AC();
    if (mus.ctx.state === "suspended" && gesture) mus.ctx.resume().catch(() => {});
    if (!mus.src && (gesture || mus.ctx.state === "running")) {
      mus.src = mus.ctx.createMediaElementSource(mus.audio);
      mus.an = mus.ctx.createAnalyser();
      mus.an.fftSize = 1024; mus.an.smoothingTimeConstant = 0.6;
      mus.data = new Uint8Array(mus.an.frequencyBinCount);
      mus.src.connect(mus.an); mus.an.connect(mus.ctx.destination);
    }
  } catch (e) { console.warn("[tv] audio graph:", e && e.message); }
}
async function playMusic(gesture) {
  if (!mus.url || !root) return;
  graph(gesture);
  try {
    await mus.audio.play();
    hideStart();
  } catch (e) {
    if (e && e.name === "NotAllowedError") { mus.need = true; showStart(); paintMusic(); }
    else if (e && e.name !== "AbortError") { console.warn("[tv] music:", e && e.message); toast(T("tvMusicErr")); }
  }
}
function toggleMusic(gesture) {
  if (!mus.url) return pickMusic();
  if (mus.on) mus.audio.pause(); else playMusic(gesture);
}
function pickMusic() {
  const inp = $(".tv-mfile", root);
  if (!inp) return;
  graph(true); // контекст создаём в жесте нажатия — после выбора файла он уже «бежит»
  inp.value = "";
  inp.click();
}
async function onPicked(file) {
  if (!file || !root) return;
  if (!(file.type.startsWith("audio/") || AUDIO_EXT.test(file.name))) { toast(T("tvMusicBad")); return; }
  const my = ++mus.seq;
  setTrack(file, file.name);
  playMusic(true);
  let saved = true;
  try { await trackPut({ blob: file, name: mus.name, type: file.type, size: file.size, at: Date.now() }); }
  catch (e) { saved = false; console.warn("[tv] music not stored:", e && e.message); }
  if (my === mus.seq) toast(T(saved ? "tvMusicSaved" : "tvMusicTemp"));
  paintMusic();
}
function clearMusic(btn) {
  // удаление — со второго нажатия: случайный тап гостя по экрану не сотрёт трек
  if (!btn.classList.contains("is-armed")) {
    btn.classList.add("is-armed");
    setLabel(btn, "tvMusicClearQ");
    showTip(btn);
    clearTimeout(mus.armT);
    mus.armT = setTimeout(() => { if (btn.isConnected) { btn.classList.remove("is-armed"); setLabel(btn, "tvMusicClear"); } }, 3200);
    return;
  }
  clearTimeout(mus.armT);
  mus.seq++;
  stopMusic();
  trackDel().catch((e) => console.warn("[tv] music delete:", e && e.message));
  toast(T("tvMusicGone"));
  paintMusic();
}
// остановить и отпустить трек (ТВ закрыт или трек удалён); файл в IndexedDB остаётся, если не удаляли
function stopMusic() {
  cancelAnimationFrame(mus.raf); mus.raf = 0;
  if (mus.audio) { mus.audio.pause(); mus.audio.removeAttribute("src"); mus.audio.load(); }
  if (mus.url) URL.revokeObjectURL(mus.url);
  mus.url = ""; mus.name = ""; mus.on = false; mus.need = false;
  hideStart();
  setBeat(0);
}
function closeMusic() {
  stopMusic();
  try { mus.ctx && mus.ctx.close(); } catch {}
  mus.ctx = mus.src = mus.an = mus.data = null; mus.audio = null;
}
async function restoreMusic() {
  let rec = null;
  try { rec = await trackGet(); } catch (e) { console.warn("[tv] music restore:", e && e.message); }
  if (!root || !rec || !(rec.blob instanceof Blob) || mus.url) return paintMusic();
  setTrack(rec.blob, rec.name);
  paintMusic();
  playMusic(false); // автозапуск со звуком браузер обычно не даёт — тогда ждём одно касание
}
// большая кнопка ▶: одно касание запускает музыку (политика автовоспроизведения)
function showStart() {
  if (!root || $(".tv-mstart", root)) return;
  root.insertAdjacentHTML("beforeend", ib({ ic: "play", label: "tvMusicStart", cls: "b-primary tv-mstart", attrs: { "data-tip": "off" } }));
  const b = $(".tv-mstart", root);
  b.addEventListener("click", (e) => { e.stopPropagation(); playMusic(true); });
}
function hideStart() { root && $(".tv-mstart", root)?.remove(); }
function paintMusic() {
  const box = root && $(".tv-mus", root);
  if (!box) return;
  const has = !!mus.url, name = mus.name || "—";
  box.innerHTML = (has
    ? ib({ ic: "sound-off", icOn: "sound-on", label: "tvMusicOff", labelOn: "tvMusicOn", vars: { name }, title: mus.on ? "tvMusicOnT" : "tvMusicOffT", pressed: mus.on, attrs: { "data-c": "mplay" } }) +
      `<input type="range" class="b-range tv-vol" min="0" max="1" step="0.05" value="${vol()}" style="--v:${Math.round(vol() * 100)}%" data-lbl="lbl.tvMusicVol" data-lbl-title="off" aria-label="${esc(lbl("tvMusicVol"))}">` +
      ib({ ic: "file", label: "tvMusicReplace", attrs: { "data-c": "mpick" } }) +
      ib({ ic: "del", label: "tvMusicClear", cls: "b-danger", attrs: { "data-c": "mdel" } })
    : ib({ ic: "file", label: "tvMusicPick", attrs: { "data-c": "mpick" } })) +
    `<input class="tv-mfile" type="file" accept="audio/*" hidden tabindex="-1">`;
  $(".tv-mfile", box).addEventListener("change", (e) => onPicked(e.target.files && e.target.files[0]));
  const r = $(".tv-vol", box);
  if (r) r.addEventListener("input", () => {
    const v = clamp(parseFloat(r.value) || 0, 0, 1);
    if (mus.audio) mus.audio.volume = v;
    r.style.setProperty("--v", `${Math.round(v * 100)}%`);
    try { localStorage.setItem(VKEY, String(v)); } catch {}
  });
  root.classList.toggle("has-music", has);
}
// пульс неона: энергия низких частот (бочка, бас) относительно её же скользящего среднего
function setBeat(v) {
  if (!root) return;
  const s = v.toFixed(3);
  for (const n of root.querySelectorAll(".tv-neon, .tv-logo")) n.style.setProperty("--beat", s);
}
function beat() {
  if (mus.raf || !mus.an || rmq.matches) return;
  const tick = (t) => {
    mus.raf = 0;
    if (!root || !mus.on || !mus.an || rmq.matches) { setBeat(0); return; }
    mus.raf = requestAnimationFrame(tick);
    if (t - mus.last < 33) return; // ~30 кадров в секунду хватает глазу и бережёт ТВ
    mus.last = t;
    mus.an.getByteFrequencyData(mus.data);
    const hz = mus.ctx.sampleRate / mus.an.fftSize, hi = Math.max(2, Math.round(160 / hz));
    let e = 0;
    for (let i = 1; i <= hi; i++) e += mus.data[i];
    e /= hi * 255;
    mus.avg += (e - mus.avg) * 0.04;
    mus.peak = Math.max(e, mus.peak * 0.995, mus.avg + 0.05);
    const k = clamp((e - mus.avg * 0.85) / Math.max(0.05, mus.peak - mus.avg * 0.85), 0, 1);
    mus.lvl = k > mus.lvl ? k : mus.lvl * 0.86; // быстрый удар, плавный спад
    setBeat(mus.lvl);
  };
  mus.raf = requestAnimationFrame(tick);
}
rmq.addEventListener?.("change", () => { if (rmq.matches) setBeat(0); else beat(); });

async function open() {
  if (root) return;
  langAtOpen = lang;
  const ln = tvLang();
  if (ln !== "auto" && ln !== lang) tvSetLang(ln);
  // фокус клавиатуры — в ТВ (страница под ним inert, shell.js); после выхода вернём, где был
  focusBack = document.activeElement !== document.body ? document.activeElement : null;
  root = el("div", { class: "tv idle", id: "tv", role: "dialog", "aria-modal": "true", "aria-label": "Stone Shop TV", tabindex: "-1" });
  root.innerHTML = `<div class="tv-bg" aria-hidden="true"></div><div class="tv-aura"></div><div class="tv-slides"></div><div class="tv-grain"></div><div class="tv-neon" aria-hidden="true"></div>
    <header class="tv-top"></header>
    <div class="tv-foot"><div class="tv-cnt mono"></div><div class="tv-bars"></div></div>
    <div class="tv-tick"></div><div class="tv-pause mono"></div><div class="tv-ctl b-frame" role="toolbar" aria-label="Stone Shop TV"></div>`;
  document.body.appendChild(root);
  document.body.classList.add("tv-on", "lock");
  document.documentElement.lang = lang; // язык экрана мог смениться выше, до появления root (обработчик "lang" ждёт root)
  root.focus({ preventScroll: true });
  paused = false;
  list = playlist();
  chrome();
  bindTouch();
  addEventListener("keydown", keys, true);
  addEventListener("resize", onResize);
  document.addEventListener("visibilitychange", onVis);
  document.addEventListener("fullscreenchange", onFull);
  wakeLock();
  restoreMusic();
  // подгон имён меряет шрифт — ждём Unbounded
  try { await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]); } catch {}
  if (!root) return;
  timer = setInterval(loop, 120);
  idx = 0;
  warmPhotos();
  await go(0).catch((e) => console.warn(e));
  wakeUi();
}
function close() {
  if (!root) return;
  clearInterval(timer); clearTimeout(clockT); clearTimeout(idleT);
  destroy(cur); destroy(nxt?.node ? nxt : null);
  cur = nxt = null;
  removeEventListener("keydown", keys, true);
  removeEventListener("resize", onResize);
  clearTimeout(rzT);
  document.removeEventListener("visibilitychange", onVis);
  document.removeEventListener("fullscreenchange", onFull);
  closeMusic();
  try { wake && wake.release(); } catch {}
  wake = null;
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  root.remove(); root = null;
  document.body.classList.remove("tv-on", "paused");
  if (!document.querySelector(".sheet.on, .drawer.on, .builder.on")) document.body.classList.remove("lock");
  // ТВ сам переключал язык (авто или L) — возвращаем тот, что был до входа
  if (langAtOpen && langAtOpen !== lang) { tvSetLang(langAtOpen); api.applyLang && api.applyLang(); }
  restoreFocus(focusBack); focusBack = null;
}
// после выхода из режима — фокус туда, где он был до входа (когда shell.js уже снял inert со страницы)
function restoreFocus(b) {
  setTimeout(() => { if (b && b.isConnected && !b.closest("[inert]") && (!document.activeElement || document.activeElement === document.body)) b.focus({ preventScroll: true }); }, 0);
}
function leave() { history.replaceState(history.state, "", location.pathname + location.search); close(); }
// ТВ стоит на Wi-Fi бара: просим сервис-воркер заранее положить в кэш 2K-снимки — обрыв сети не оставит слайды без фото
function warmPhotos() {
  const urls = [...STRAINS, ...PRODUCTS].map((it) => it.photoFull).filter(Boolean);
  urls.push("/stone/img/gtr-lounge-1600.webp", "/stone/img/gtr-lounge-bg.webp");
  try { navigator.serviceWorker?.controller?.postMessage({ type: "warm", urls }); } catch {}
}

function route(h = location.hash) { if (h === "#tv") open(); else close(); }
onReady(() => route());
on("route", route);
// смена языка: шапка, бегущая строка и текущий слайд — сразу (при авто-смене на круге go уже идёт)
on("lang", () => { if (!root) return; document.documentElement.lang = lang; chrome(); list = playlist(); destroy(nxt?.node ? nxt : null); nxt = null; if (!busy) go(Math.min(idx, list.length - 1)); else paintBars(); });
// правки пульта (цены, наличие, хит) — новый плейлист со следующего слайда
on("overrides", () => { if (!root) return; const s = list[idx]; list = playlist(); const k = list.findIndex((x) => x.kind === s.kind && x.it === s.it && x.cat === s.cat && x.page === s.page); idx = k >= 0 ? k : Math.min(idx, list.length - 1); destroy(nxt?.node ? nxt : null); nxt = null; paintBars(); ticker(); });
