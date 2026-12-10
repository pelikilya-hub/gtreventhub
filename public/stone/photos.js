// Живые фото Stone Shop: неоновая рамка у карточек, галерея «Фото | 3D-макро»
// в шторке, фото-режим макро (app.js зовёт api.drawPhoto / api.loadPhoto),
// атмосферные фоны слайдов, полосы разделов и интро макро-объектива.
// Картинки готовит scripts/stone-photos.py (card / full / bg .webp в /stone/img).
import { STRAINS, PRODUCTS } from "./data.js";
import { T, $, el, extendLang, on, onReady, api, buzz } from "./core.js";
import { getModel, renderBud } from "./bud.js";

extendLang({
  ru: {
    phPhoto: "Фото", ph3d: "3D-макро", phSimilar: "фото: похожий сорт", phLive: "живое фото", phHud: "фото 2K", phHelp: "Щипок или колёсико — зум · тяни — двигай · двойной тап — ближе",
    phInf: "∞ 3D-макро", phInfS: "бесконечный зум трихом", phToPhoto: "📷 Фото", phToPhotoS: "живой снимок",
    phIntroPh: "МАКРО · ЖИВОЕ ФОТО", phIntro3d: "∞ БЕСКОНЕЧНЫЙ ЗУМ ТРИХОМ", phLoad: "проявляем 2K",
  },
  en: {
    phPhoto: "Photo", ph3d: "3D macro", phSimilar: "photo: similar cut", phLive: "real photo", phHud: "photo 2K", phHelp: "Pinch or wheel to zoom · drag to move · double-tap to get closer",
    phInf: "∞ 3D macro", phInfS: "infinite trichome zoom", phToPhoto: "📷 Photo", phToPhotoS: "real shot",
    phIntroPh: "MACRO · REAL PHOTO", phIntro3d: "∞ INFINITE TRICHOME ZOOM", phLoad: "developing 2K",
  },
});

const IMG = "/stone/img/";
const byId = (id) => STRAINS.find((s) => s.id === id) || PRODUCTS.find((p) => p.id === id);
// цвет неоновой рамки: сатива — лайм, индика — фиолет, гибрид — циан, гаш — янтарь
const RIM = { sativa: "198,255,61", indica: "196,155,255", hybrid: "0,229,255", hash: "255,190,80" };
const rimOf = (it) => RIM[it.bud ? it.type : it.cat] || "255,63,164";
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
const LAMP_BG = { studio: "#050307", uv: "#0a0418", sun: "#0b0604" };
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
let bloomCv = null;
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
  // только видимая часть исходника — на большом зуме это быстрее и чётче
  const vx0 = Math.max(0, dx), vy0 = Math.max(0, dy), vx1 = Math.min(W, dx + dw), vy1 = Math.min(H, dy + dh);
  if (vx1 > vx0 && vy1 > vy0) {
    g.imageSmoothingQuality = o.hq ? "high" : "low";
    const sx = ((vx0 - dx) / dw) * nw, sy = ((vy0 - dy) / dh) * nh, sw = ((vx1 - vx0) / dw) * nw, sh = ((vy1 - vy0) / dh) * nh;
    g.drawImage(img, sx, sy, sw, sh, vx0, vy0, vx1 - vx0, vy1 - vy0);
  }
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
    g.globalAlpha = o.lamp === "uv" ? 0.5 : o.lamp === "sun" ? 0.34 : 0.22;
    g.imageSmoothingQuality = "high";
    g.drawImage(bloomCv, 0, 0, W, H);
  }
  g.restore();
}
Object.assign(api, { loadPhoto, drawPhoto });

// ——— карточки: кадр в рамке + метка «живое фото» ———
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
    art.insertAdjacentHTML("beforeend", `<span class="ph-live"><i></i>${T("phLive")}</span>`);
  });
}

// ——— слайды героя: притушенное фото под текстом, неоновый тон ———
const HERO = { s1: "purple-plant", s2: "nugs-frosty", s3: "nugs-orange" };
function decorateDeck() {
  for (const [k, n] of Object.entries(HERO)) {
    const fx = document.querySelector(`#slides .slide.${k} .bgfx`);
    if (fx && !fx.querySelector(".ph-hero")) fx.insertAdjacentHTML("afterbegin", `<div class="ph-hero ph-${k}" style="background-image:url(${IMG}${n}-bg.webp)"></div>`);
  }
}

// ——— полосы-заголовки разделов ———
const BAND = {
  flower: ["nugs-green", "198,255,61"], prerolls: ["jars-preroll", "198,255,61"], hash: ["zookies", "255,176,40"],
  edibles: ["nugs-bowl", "255,122,26"], drinks: ["flower-plant", "0,229,255"], cocktails: ["nugs-purple", "255,63,164"],
  tobacco: ["jars-hemp", "214,150,70"], gear: ["mason-jars", "139,92,255"],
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
    ${isBud ? `<div class="ph-seg" role="tablist"><button class="on" data-i="0">📷 ${T("phPhoto")}</button><button data-i="1">◎ ${T("ph3d")}</button><i></i></div>` : ""}
    <span class="ph-cap">${it.photoSimilar ? T("phSimilar") : `<i></i>${T("phLive")}`}</span>
    <button class="btn pink macro-btn">${T("macro")}</button>`;
  const track = art.querySelector(".ph-track");
  const seg = art.querySelector(".ph-seg");
  const cap = art.querySelector(".ph-cap");
  let idx = 0, drawn = false;
  const draw3d = () => {
    if (drawn || !isBud) return;
    drawn = true;
    const c = art.querySelector(".ph-3d canvas");
    renderBud(c.getContext("2d"), getModel(it), { cx: 360, cy: 340, S: 600, w: 720, h: 720, lamp: "studio", shadow: true });
  };
  if (isBud) {
    setTimeout(() => requestAnimationFrame(draw3d), 420);  // заранее, чтобы свайп был мгновенным
    const ind = seg.querySelector("i");
    track.addEventListener("scroll", () => {
      const u = track.scrollLeft / Math.max(1, track.clientWidth);
      ind.style.transform = `translateX(${Math.min(1, Math.max(0, u)) * 100}%)`;
      const n = Math.round(u);
      if (n !== idx) {
        idx = n; buzz(6);
        seg.querySelectorAll("button").forEach((b) => b.classList.toggle("on", +b.dataset.i === idx));
        cap.classList.toggle("hide", idx === 1);
        if (idx === 1) draw3d();
      }
    }, { passive: true });
    seg.querySelectorAll("button").forEach((b) => (b.onclick = () => {
      const i = +b.dataset.i;
      if (i === 1) draw3d();
      track.scrollTo({ left: i * track.clientWidth, behavior: still ? "auto" : "smooth" });
    }));
  }
  const open = () => api.openMacro(it, { mode: idx === 1 ? "proc" : "photo" });
  art.querySelector(".macro-btn").onclick = open;
  art.querySelector(".ph-slide img").addEventListener("click", open);
}
on("sheet:open", ({ item, el: S }) => {
  if (item.photoFull) loadPhoto(item.photoFull).catch(() => {});  // заранее, к фото-макро
  if (item.photo) upgradeSheet(item, S);
});

// ——— макро: переключатель режимов + интро «объектива» ———
let mx = null;
function macroUi() {
  const box = $("#macro");
  let sw = box.querySelector(".ph-switch"), intro = box.querySelector(".ph-intro");
  if (!sw) {
    sw = el("button", { class: "ph-switch" });
    box.querySelector(".hud").appendChild(sw);
    sw.onclick = () => { if (!mx) return; buzz(12); api.openMacro(mx.item, { mode: mx.mode === "photo" ? "proc" : "photo" }); };
  }
  if (!intro) {
    intro = el("div", { class: "ph-intro" });
    box.insertBefore(intro, box.querySelector(".vign"));
  }
  return { sw, intro };
}
on("macro:open", ({ item, mode }) => {
  const again = mx && mx.item === item && $("#macro .ph-intro.on");
  mx = { item, mode };
  const { sw, intro } = macroUi();
  sw.hidden = !(item.photoFull && item.bud);  // у гаша 3D-модели нет
  sw.classList.remove("pulse");
  sw.innerHTML = mode === "photo" ? `<b>${T("phInf")}</b><small>${T("phInfS")}</small>` : `<b>${T("phToPhoto")}</b><small>${T("phToPhotoS")}</small>`;
  clearTimeout(intro._t);
  intro.innerHTML = `<div class="ph-intro-bg"></div><div class="ph-intro-t"><div class="kicker">${mode === "photo" ? T("phIntroPh") : T("phIntro3d")}</div><div class="nm">${item.name}</div><div class="ph-load"><i></i><span>${T("phLoad")}</span></div></div>`;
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
on("macro:zoom", ({ mode, atMax }) => {
  const sw = $("#macro .ph-switch");
  if (sw && !sw.hidden) sw.classList.toggle("pulse", mode === "photo" && atMax);
});
on("macro:close", () => { const i = $("#macro .ph-intro"); if (i) { clearTimeout(i._t); i.className = "ph-intro"; } mx = null; });

// ——— запуск ———
on("menu:rendered", decorateAll);  // меню и слайды пересобираются при смене языка
onReady(decorateAll);
