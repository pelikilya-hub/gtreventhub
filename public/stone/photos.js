// Живые фото Stone Shop: неоновая рамка у карточек, галерея «Фото | 3D-макро»
// в шторке, фото-режим макро (app.js зовёт api.drawPhoto / api.loadPhoto),
// атмосферные фоны слайдов, полосы разделов и интро макро-объектива.
// Картинки готовит scripts/stone-photos.py (card / full / bg .webp в /stone/img).
import { STRAINS, PRODUCTS } from "./data.js";
import { T, $, el, extendLang, on, onReady, api, buzz } from "./core.js";
import { getModel, renderBud, budThumb, hasThumb } from "./bud.js";
import { productArt } from "./art.js";
import { ic, ib } from "./ui.js";

extendLang({
  ru: {
    phPhoto: "Фото", ph3d: "3D-макро", phSimilar: "фото: похожий сорт", phLive: "живое фото", phHud: "фото 2K", phHelp: "Щипок или колёсико — зум · тяни — двигай · двойной тап — ближе",
    phInf: "3D-макро", phInfS: "бесконечный зум трихом", phToPhoto: "Фото", phToPhotoS: "живой снимок", phView: "Вид",
    phIntroPh: "МАКРО · ЖИВОЕ ФОТО", phIntro3d: "БЕСКОНЕЧНЫЙ ЗУМ ТРИХОМ", phLoad: "проявляем 2K",
    phOff: "Фото 2K не загрузилось — показываем 3D-макро",
    phOffX: "Фото 2K не загрузилось — проверь связь",
  },
  en: {
    phPhoto: "Photo", ph3d: "3D macro", phSimilar: "photo: similar cut", phLive: "real photo", phHud: "photo 2K", phHelp: "Pinch or wheel to zoom · drag to move · double-tap to get closer",
    phInf: "3D macro", phInfS: "infinite trichome zoom", phToPhoto: "Photo", phToPhotoS: "real shot", phView: "View",
    phIntroPh: "MACRO · REAL PHOTO", phIntro3d: "INFINITE TRICHOME ZOOM", phLoad: "developing 2K",
    phOff: "2K photo didn’t load — showing the 3D macro",
    phOffX: "2K photo didn’t load — check your connection",
  },
});

const IMG = "/stone/img/";
const byId = (id) => STRAINS.find((s) => s.id === id) || PRODUCTS.find((p) => p.id === id);
// цвет неоновой рамки по типу: индика — красный, сатива — янтарь, гибрид — серебро, гаш — тёплый янтарь
const RIM = { sativa: "245,184,61", indica: "255,90,78", hybrid: "217,219,224", hash: "255,190,80" };
const rimOf = (it) => RIM[it.bud ? it.type : it.cat] || "229,35,27";
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ——— загрузка ———
const cache = new Map();
function loadPhoto(url) {
  if (!cache.has(url)) {
    cache.set(url, new Promise((res, rej) => {
      const i = new Image();
      i.decoding = "async";
      i.onload = () => (i.decode ? i.decode().catch(() => {}) : Promise.resolve()).then(() => res(i));
      i.onerror = () => { cache.delete(url); rej(new Error("photo: " + url)); };
      i.src = url;
    }));
  }
  return cache.get(url);
}

// ——— фото-макро: кадр + «лампа» + блум ———
const LAMP_BG = { studio: "#060708", uv: "#0a0418", sun: "#0b0604" };
const tinyCache = new WeakMap();
function tinyOf(img) {
  let c = tinyCache.get(img);
  if (!c) {
    c = document.createElement("canvas");
    const k = 40 / Math.max(img.naturalWidth, img.naturalHeight);
    c.width = Math.max(2, Math.round(img.naturalWidth * k)); c.height = Math.max(2, Math.round(img.naturalHeight * k));
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    tinyCache.set(img, c);
  }
  return c;
}
// где на кадре сама шишка: маска «насыщенный и не тёмный» по уменьшенной копии.
// Серый стол и чёрный фон — ненасыщенные, в рамку не попадают. Доли кадра 0..1.
const focusCache = new WeakMap();
function focusOf(img) {
  let f = focusCache.get(img);
  if (f) return f;
  f = { x0: 0, x1: 1, y0: 0, y1: 1, cx: 0.5, cy: 0.5 };
  try {
    const c = document.createElement("canvas");
    const k = 96 / Math.max(img.naturalWidth, img.naturalHeight);
    const w = (c.width = Math.max(4, Math.round(img.naturalWidth * k))), h = (c.height = Math.max(4, Math.round(img.naturalHeight * k)));
    const x = c.getContext("2d", { willReadFrequently: true });
    x.drawImage(img, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data, xs = [], ys = [];
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
      if (mx > 46 && (mx - mn) / mx > 0.28) { xs.push(p % w); ys.push((p / w) | 0); }
    }
    if (xs.length > w * h * 0.03) {
      const q = (a, t) => a[Math.min(a.length - 1, Math.floor(a.length * t))];
      xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
      f = { x0: q(xs, 0.02) / w, x1: (q(xs, 0.98) + 1) / w, y0: q(ys, 0.02) / h, y1: (q(ys, 0.98) + 1) / h, cx: q(xs, 0.5) / w, cy: q(ys, 0.5) / h };
    }
  } catch {}
  focusCache.set(img, f);
  return f;
}
// первый кадр макро: шишка крупно и по центру, а не стол под ней
function photoView(img, { w, h, S0, maxS }) {
  const f = focusOf(img), ar = img.naturalWidth / img.naturalHeight;
  const S = Math.max(S0 * 1.15, Math.min(maxS, (h * 0.6) / Math.max(0.2, f.y1 - f.y0)));
  const bx = (f.x0 + f.x1) / 2, by = (f.y0 + f.y1) / 2;
  return { S, cx: w / 2 - (bx - 0.5) * S * ar, cy: h * 0.47 - (by - 0.5) * S };
}
let bloomCv = null, featherCv = null;
// o: { cx, cy, S — высота фото в css px, dpr, lamp, hq }
function drawPhoto(g, img, o) {
  const W = g.canvas.width, H = g.canvas.height, d = o.dpr || 1;
  const nw = img.naturalWidth, nh = img.naturalHeight;
  const dh = o.S * d, dw = dh * (nw / nh), dx = o.cx * d - dw / 2, dy = o.cy * d - dh / 2;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
  g.fillStyle = LAMP_BG[o.lamp] || LAMP_BG.studio; g.fillRect(0, 0, W, H);
  // амбиент: размытая копия кадра растекается светом вокруг фото
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "low";
  g.globalAlpha = 0.42;
  g.drawImage(tinyOf(img), dx - dw * 0.35, dy - dh * 0.35, dw * 1.7, dh * 1.7);
  g.globalAlpha = 1;
  // только видимая часть исходника — на большом зуме это быстрее и чётче.
  // Края кадра растворяются по альфе в амбиент (размытое продолжение того же фото) — без рамки
  const vx0 = Math.max(0, dx), vy0 = Math.max(0, dy), vx1 = Math.min(W, dx + dw), vy1 = Math.min(H, dy + dh);
  if (vx1 > vx0 && vy1 > vy0) {
    const fc = featherCv || (featherCv = document.createElement("canvas"));
    if (fc.width !== W || fc.height !== H) { fc.width = W; fc.height = H; }
    const f2 = fc.getContext("2d");
    f2.globalCompositeOperation = "copy";
    f2.imageSmoothingEnabled = true; f2.imageSmoothingQuality = o.hq ? "high" : "low";
    const sx = ((vx0 - dx) / dw) * nw, sy = ((vy0 - dy) / dh) * nh, sw = ((vx1 - vx0) / dw) * nw, sh = ((vy1 - vy0) / dh) * nh;
    f2.drawImage(img, sx, sy, sw, sh, vx0, vy0, vx1 - vx0, vy1 - vy0);
    f2.globalCompositeOperation = "destination-in";
    const fe = Math.min(dw, dh) * 0.08;
    [[dx, 0, dx + dw, 0, fe / dw], [0, dy, 0, dy + dh, fe / dh]].forEach(([x0, y0, x1, y1, k]) => {
      const eg = f2.createLinearGradient(x0, y0, x1, y1);
      eg.addColorStop(0, "rgba(0,0,0,0)"); eg.addColorStop(k, "#000"); eg.addColorStop(1 - k, "#000"); eg.addColorStop(1, "rgba(0,0,0,0)");
      f2.fillStyle = eg; f2.fillRect(0, 0, W, H);
    });
    f2.globalCompositeOperation = "source-over";
    g.drawImage(fc, 0, 0);
  }
  // студийная темнота вокруг шишки (стол и фон уходят в цвет лампы) —
  // до света лампы, чтобы её тонировка легла одинаково и прямоугольник фото не читался
  const bg = LAMP_BG[o.lamp] || LAMP_BG.studio;
  const rgb = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16)).join(",");
  const f = focusOf(img);
  const ex = dx + ((f.x0 + f.x1) / 2) * dw, ey = dy + ((f.y0 + f.y1) / 2) * dh;
  const rx = Math.max(0.2, (f.x1 - f.x0) / 2) * dw * 1.8, ry = Math.max(0.2, (f.y1 - f.y0) / 2) * dh * 2;
  g.save();
  g.translate(ex, ey); g.scale(rx, ry);
  const vg = g.createRadialGradient(0, 0, 0, 0, 0, 1);
  // прозрачно над шишкой → почти фон у её краёв → ровно фон дальше (амбиент и стол не дают «рамку»)
  vg.addColorStop(0, `rgba(${rgb},0)`); vg.addColorStop(0.45, `rgba(${rgb},0)`); vg.addColorStop(0.72, `rgba(${rgb},0.86)`); vg.addColorStop(1, `rgba(${rgb},1)`);
  g.fillStyle = vg;
  g.fillRect(-(ex + 10) / rx, -(ey + 10) / ry, (W + 20) / rx, (H + 20) / ry);
  g.restore();
  // свет лампы
  const fill = (op, c) => { g.globalCompositeOperation = op; g.fillStyle = c; g.fillRect(0, 0, W, H); };
  if (o.lamp === "uv") {
    fill("color", "rgba(116,60,255,0.7)");
    fill("soft-light", "rgba(0,229,255,0.36)");
    fill("multiply", "rgb(172,150,255)");
  } else if (o.lamp === "sun") {
    fill("soft-light", "rgba(255,158,60,0.55)");
    fill("multiply", "rgb(255,234,200)");
  } else {
    fill("soft-light", "rgba(255,247,214,0.10)");
  }
  // блум: уменьшенная копия кадра поверх через screen — трихомы «светятся»
  if (o.hq) {
    const bw = Math.max(8, Math.round(W / 10)), bh = Math.max(8, Math.round(H / 10));
    bloomCv = bloomCv || document.createElement("canvas");
    if (bloomCv.width !== bw || bloomCv.height !== bh) { bloomCv.width = bw; bloomCv.height = bh; }
    const b = bloomCv.getContext("2d");
    b.globalCompositeOperation = "copy"; b.imageSmoothingEnabled = true;
    b.drawImage(g.canvas, 0, 0, bw, bh);
    g.globalCompositeOperation = "screen";
    // UV — сдержанно: иначе белые трихомы складываются в пересвет
    g.globalAlpha = o.lamp === "uv" ? 0.26 : o.lamp === "sun" ? 0.28 : 0.2;
    g.imageSmoothingQuality = "high";
    g.drawImage(bloomCv, 0, 0, W, H);
  }
  g.restore();
}
Object.assign(api, { loadPhoto, drawPhoto, photoView });

// ——— карточки: кадр в рамке + метка «живое фото» ———
const liveTag = (it) => !!it.bud || it.cat === "hash";
function decorateCards(root) {
  root.querySelectorAll(".card.has-ph").forEach((c) => {
    const it = byId(c.dataset.id);
    const art = c.querySelector(".art");
    if (!it || !art || art.querySelector(".ph-frame")) return;
    c.style.setProperty("--rim", rimOf(it));
    const img = art.querySelector("img");
    if (!img) return;
    img.decoding = "async";
    const fr = el("div", { class: "ph-frame" });
    art.insertBefore(fr, img);
    fr.appendChild(img);
    // «живое фото» — плашка-иконка без слов; имя — в aria-label/подсказке (меню пересобирается при смене языка).
    // Только шишки и гаш: у коктейлей, табака и аксессуаров фото — иллюстрация товара, не «тот самый» кадр
    if (!liveTag(it)) return;
    const t = T("phLive");
    art.insertAdjacentHTML("beforeend", `<span class="ph-live" role="img" aria-label="${t}" title="${t}" data-tip="${t}">${ic("real-photo")}</span>`);
  });
}

// ——— слайды героя ———
// Фон слайдов — рендеры интерьера GTR (store / den / lounge), они заданы в stone.css (.hero-bg);
// фото-подложки .ph-hero больше не вставляем.
const HERO = {};
function decorateDeck() {
  for (const [k, n] of Object.entries(HERO)) {
    const fx = document.querySelector(`#slides .slide.${k} .bgfx`);
    if (fx && !fx.querySelector(".ph-hero")) fx.insertAdjacentHTML("afterbegin", `<div class="ph-hero ph-${k}" style="background-image:url(${IMG}${n}-bg.webp)"></div>`);
  }
}

// ——— полосы-заголовки разделов ———
const BAND = {
  flower: ["nugs-green", "255,52,39"], prerolls: ["jars-preroll", "255,52,39"], hash: ["zookies", "245,166,35"],
  edibles: ["nugs-bowl", "245,166,35"], drinks: ["flower-plant", "245,166,35"], cocktails: ["nugs-purple", "229,35,27"],
  tobacco: ["jars-hemp", "245,166,35"], gear: ["mason-jars", "229,35,27"],
};
function decorateBands(menu) {
  menu.querySelectorAll(".sec").forEach((sec) => {
    const b = BAND[sec.id.replace("sec-", "")];
    const h2 = sec.querySelector(":scope > h2");
    if (!b || !h2 || sec.querySelector(".ph-band")) return;
    const band = el("div", { class: "ph-band" });
    band.style.setProperty("--tint", b[1]);
    band.innerHTML = `<div class="ph-band-bg" style="background-image:url(${IMG}${b[0]}-bg.webp)"></div>`;
    sec.insertBefore(band, h2);
    band.appendChild(h2);
  });
  bands = [...document.querySelectorAll(".ph-band-bg")];
  parallax();
}
// лёгкий параллакс фона полос
let bands = [], ticking = false;
function parallax() {
  if (still || ticking) return;
  ticking = true;
  requestAnimationFrame(() => {
    ticking = false;
    const vh = innerHeight;
    for (const b of bands) {
      const r = b.parentElement.getBoundingClientRect();
      if (r.bottom < -50 || r.top > vh + 50) continue;
      b.style.transform = `translate3d(0,${((r.top + r.height / 2 - vh / 2) * -0.14).toFixed(1)}px,0)`;
    }
  });
}
addEventListener("scroll", parallax, { passive: true });

function decorateAll() {
  const menu = $("#menu");
  decorateDeck();
  if (menu) { decorateCards(menu); decorateBands(menu); }
}

// ——— шторка: галерея «Фото | 3D-макро» ———
// «Фото | 3D» — один срезанный сегмент из двух радио-иконок
const segBtn = (icon, label, i, on) => ib({ ic: icon, label, attrs: { role: "radio", "aria-checked": String(on), tabindex: on ? "0" : "-1", "data-i": i }, cls: on ? "on" : "" });
function upgradeSheet(it, S) {
  const art = S.querySelector(".sh-art");
  if (!art) return;
  const isBud = !!it.bud;
  art.classList.add("ph-art");
  art.classList.toggle("ph-solo", !isBud);
  art.style.setProperty("--rim", rimOf(it));
  art.innerHTML = `<div class="ph-amb" style="background-image:url(${it.photo})"></div>
    <div class="ph-track">
      <div class="ph-slide"><img src="${it.photo}" alt="${it.name}" draggable="false"></div>
      ${isBud ? `<div class="ph-slide ph-3d"><canvas width="720" height="720"></canvas></div>` : ""}
    </div>
    ${isBud ? `<div class="ph-seg b-seg b-glass-group" role="radiogroup" aria-label="${T("phView")}">${segBtn("photo", "lbl.tabPhoto", 0, true)}${segBtn("3d", "lbl.tab3d", 1, false)}</div>` : ""}
    ${liveTag(it) ? `<span class="ph-cap">${ic(it.photoSimilar ? "similar" : "real-photo")}<span>${it.photoSimilar ? T("phSimilar") : T("phLive")}</span></span>` : ""}
    ${ib({ ic: "macro", label: "lbl.macro", cls: "b-glass macro-btn" })}`;
  const track = art.querySelector(".ph-track");
  const seg = art.querySelector(".ph-seg");
  const cap = art.querySelector(".ph-cap");
  let idx = 0, drawn = false, noPhoto = false;
  const c3 = art.querySelector(".ph-3d canvas");
  // полный 3D-рендер тяжёлый (~0.2 с на десктопе) — только по запросу, не во время выезда шторки
  const draw3d = () => {
    if (drawn || !isBud) return;
    drawn = true;
    requestAnimationFrame(() => { if (c3.isConnected) renderBud(c3.getContext("2d"), getModel(it), { cx: 360, cy: 340, S: 600, w: 720, h: 720, lamp: "studio", shadow: true }); });
  };
  if (isBud) {
    // а пока — миниатюра из кэша карточек: свайп не упирается в пустой холст
    if (hasThumb(it)) { const g = c3.getContext("2d"), t = budThumb(it, 360); g.imageSmoothingQuality = "high"; g.drawImage(t, 60, 40, 600, 600); }
    const btns = [...seg.querySelectorAll("button[data-i]")];
    const mark = () => btns.forEach((b) => {
      const on = +b.dataset.i === idx;
      b.classList.toggle("on", on);
      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on ? 0 : -1;
    });
    track.addEventListener("scroll", () => {
      const u = track.scrollLeft / Math.max(1, track.clientWidth);
      if (u > 0.04) draw3d();  // свайп начался: досвайпывает композитор, рендер успевает к концу
      const n = Math.round(u);
      if (n !== idx) {
        idx = n; buzz(6);
        mark();
        cap.classList.toggle("hide", idx === 1);
        if (idx === 1) draw3d();
      }
    }, { passive: true });
    const go = (i) => {
      if (i === 1) draw3d();
      track.scrollTo({ left: i * track.clientWidth, behavior: still ? "auto" : "smooth" });
    };
    btns.forEach((b) => (b.onclick = () => go(+b.dataset.i)));
    // радиогруппа: стрелки переключают вид и переносят фокус
    seg.addEventListener("keydown", (e) => {
      if (!/^Arrow(Left|Right|Up|Down)$/.test(e.key)) return;
      e.preventDefault();
      const i = idx === 1 ? 0 : 1;
      go(i);
      btns[i].focus();
    });
    // наведение/касание кнопки «3D» — намерение: начинаем рендер чуть раньше клика
    seg.querySelector('[data-i="1"]').addEventListener("pointerenter", draw3d, { once: true, passive: true });
  }
  const open = () => api.openMacro(it, { mode: noPhoto || idx === 1 ? "proc" : "photo" });
  const mb = art.querySelector(".macro-btn"), pimg = art.querySelector(".ph-slide img");
  mb.onclick = open;
  // в ряду действий шторки уже есть «Макро» (#shM) — он жмёт эту кнопку; второй такой же на фото не нужен
  if (S.querySelector("#shM")) { mb.hidden = true; mb.tabIndex = -1; }
  pimg.addEventListener("click", open);
  // 2K-фото (~250 КБ) тянем по намерению — наведение/касание, не на каждое открытие шторки
  const warm = () => { if (it.photoFull && !noPhoto && !(navigator.connection && navigator.connection.saveData)) loadPhoto(it.photoFull).catch(() => {}); };
  for (const n of [mb, pimg]) for (const ev of ["pointerenter", "pointerdown", "focus"]) n.addEventListener(ev, warm, { once: true, passive: true });
  // фото не пришло (офлайн, 404) — без битой рамки: шишке остаётся 3D, товару — рисунок
  pimg.addEventListener("error", () => {
    noPhoto = true;
    art.querySelector(".ph-amb")?.remove();
    cap.remove();
    if (isBud) { pimg.parentElement.remove(); seg.remove(); art.classList.add("ph-solo"); idx = 1; draw3d(); }
    else { const cv = el("canvas"); const src = productArt(it, 600); cv.width = src.width; cv.height = src.height; cv.getContext("2d").drawImage(src, 0, 0); pimg.replaceWith(cv); mb.remove(); }
  }, { once: true });
}
on("sheet:open", ({ item, el: S }) => { if (item.photo) upgradeSheet(item, S); });

// ——— макро: интро «объектива» ———
// Переключатель «Фото | 3D» — сегмент #mMode в HUD (index.html, app.js): иконки photo / 3d,
// пульс у кнопки 3D на краю фото-зума. Свою кнопку в HUD больше не добавляем.
let mx = null;
function macroIntro() {
  const box = $("#macro");
  let intro = box.querySelector(".ph-intro");
  if (!intro) {
    intro = el("div", { class: "ph-intro" });
    box.insertBefore(intro, box.querySelector(".vign"));
  }
  return intro;
}
on("macro:open", ({ item, mode }) => {
  const again = mx && mx.item === item && $("#macro .ph-intro.on");
  mx = { item, mode };
  const intro = macroIntro();
  clearTimeout(intro._t);
  const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  intro.innerHTML = `<div class="ph-intro-bg"></div><div class="ph-intro-t"><div class="kicker">${ic(mode === "photo" ? "real-photo" : "infinite")}<span>${mode === "photo" ? T("phIntroPh") : T("phIntro3d")}</span></div><div class="nm">${esc(item.name)}</div><div class="ph-load"><i></i><span>${T("phLoad")}</span></div></div>`;
  intro.className = "ph-intro on" + (mode === "photo" ? " wait" : "") + (again ? " quick" : "");
  intro.t0 = performance.now();
  if (mode === "photo") $("#mHelp").textContent = T("phHelp");
});
on("macro:ready", () => {
  const intro = $("#macro .ph-intro");
  if (!intro) return;
  const min = intro.classList.contains("quick") ? 250 : 750;
  clearTimeout(intro._t);
  intro._t = setTimeout(() => intro.classList.add("out"), Math.max(0, min - (performance.now() - intro.t0)));
});
on("macro:close", () => { const i = $("#macro .ph-intro"); if (i) { clearTimeout(i._t); i.className = "ph-intro"; } mx = null; });

// ——— запуск ———
on("menu:rendered", decorateAll);  // меню и слайды пересобираются при смене языка
onReady(decorateAll);
