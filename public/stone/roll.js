// Джойнт: текстуры, рендер готового изделия и анимация скрутки.
import { rng, hexToRgb, budThumb } from "./bud.js";
import { STRAINS, ADDONS, SIZES, PAPERS, WRAPS } from "./data.js";
import { emit } from "./core.js";
import { drawFinger, drawPen, drawLighter, drawSpin, drawBeakerBong, bongLayout, Sparks, AshFlakes } from "./rollfx.js";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (t) => (t < 0 ? 0 : t > 1 ? 1 : t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const seg = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
const strainById = (id) => STRAINS.find((s) => s.id === id);
const shade = (rgb, k, a = 1) => `rgba(${rgb.map((v) => clamp(Math.round(v * k), 0, 255)).join(",")},${a})`;

export function paperOf(spec) {
  if (spec.method === "blunt") return WRAPS.find((w) => w.id === spec.paper) || WRAPS[0];
  return PAPERS.find((p) => p.id === spec.paper) || PAPERS[0];
}
export function sizeOf(spec) {
  return SIZES.find((s) => s.id === spec.size) || SIZES[2];
}

// ——— текстуры ———
const texCache = new Map();
export function paperTexture(paper) {
  if (texCache.has("p" + paper.id)) return texCache.get("p" + paper.id);
  const c = document.createElement("canvas");
  c.width = 256; c.height = 128;
  const g = c.getContext("2d");
  const R = rng(paper.id.length * 977 + paper.id.charCodeAt(0));
  g.fillStyle = paper.base;
  g.fillRect(0, 0, 256, 128);
  const fb = hexToRgb(paper.fiber);
  if (paper.leaf) {
    // лист намотан спиралью: жилки идут по диагонали, светлее полотна, с тенью;
    // каждый штрих рисуется со сдвигами ±256/±128 — тайл бесшовный (без «годовых колец»)
    const bb = hexToRgb(paper.base);
    const tile = (fn) => { for (const dx of [-256, 0, 256]) for (const dy of [-128, 0, 128]) { g.save(); g.translate(dx, dy); fn(); g.restore(); } };
    // пятнистость листа
    for (let i = 0; i < 24; i++) {
      const x = R() * 256, y = R() * 128, rx = 16 + R() * 44, ry = 7 + R() * 16, k = 0.74 + R() * 0.5, a = 0.14 + R() * 0.16;
      tile(() => {
        const gr = g.createRadialGradient(x, y, 0, x, y, rx);
        gr.addColorStop(0, shade(bb, k, a)); gr.addColorStop(1, shade(bb, k, 0));
        g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, rx, ry, -0.6, 0, Math.PI * 2); g.fill();
      });
    }
    // тонкая продольная фактура вдоль жилок
    for (let i = 0; i < 420; i++) {
      const x = R() * 256, y = R() * 128, l = 4 + R() * 12;
      g.strokeStyle = shade(bb, 0.7 + R() * 0.7, 0.1 + R() * 0.12);
      g.lineWidth = 0.4 + R() * 0.5;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + l * 0.82, y - l * 0.57); g.stroke();
    }
    // главные жилки (диагональ ~35°) с боковыми ответвлениями
    for (let i = 0; i < 5; i++) {
      const sx = i * 51 + R() * 30, bend = (R() - 0.5) * 26, w = 1.1 + R() * 1.4;
      const P = [sx, 140, sx + 70 + bend, 92, sx + 130 - bend, 40, sx + 196, -12];
      const side = [];
      for (let j = 0; j < 7; j++) {
        const t = 0.08 + j * 0.13 + R() * 0.05, u = 1 - t;
        const x = u * u * u * P[0] + 3 * u * u * t * P[2] + 3 * u * t * t * P[4] + t * t * t * P[6];
        const y = u * u * u * P[1] + 3 * u * u * t * P[3] + 3 * u * t * t * P[5] + t * t * t * P[7];
        const dir = j % 2 ? 1 : -1, l = 14 + R() * 22;
        side.push([x, y, x + l * 0.95, y + dir * l * 0.28 - l * 0.2, x + l * 1.6, y + dir * l * 0.62 - l * 0.34]);
      }
      tile(() => {
        const path = (ox, oy) => { g.beginPath(); g.moveTo(P[0] + ox, P[1] + oy); g.bezierCurveTo(P[2] + ox, P[3] + oy, P[4] + ox, P[5] + oy, P[6] + ox, P[7] + oy); };
        g.lineCap = "round";
        g.strokeStyle = shade(bb, 0.55, 0.45); g.lineWidth = w + 0.6; path(0.8, 1.2); g.stroke();
        g.strokeStyle = shade(bb, 1.42, 0.62); g.lineWidth = w; path(0, 0); g.stroke();
        g.strokeStyle = shade(bb, 1.25, 0.32); g.lineWidth = Math.max(0.5, w * 0.45);
        for (const sv of side) { g.beginPath(); g.moveTo(sv[0], sv[1]); g.quadraticCurveTo(sv[2], sv[3], sv[4], sv[5]); g.stroke(); }
      });
    }
    for (let i = 0; i < 700; i++) {
      g.fillStyle = shade(fb, 0.7 + R() * 0.9, 0.16);
      g.fillRect(R() * 256, R() * 128, 1 + R() * 2, 1 + R() * 1.5);
    }
  } else {
    // волокна
    for (let i = 0; i < 1400; i++) {
      g.strokeStyle = shade(fb, 0.85 + R() * 0.3, 0.12 + R() * 0.18);
      g.lineWidth = 0.4 + R() * 0.6;
      const x = R() * 256, y = R() * 128, a = (R() - 0.5) * 0.6, l = 3 + R() * 10;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
    // водяные линии бумаги
    g.strokeStyle = shade(fb, 0.95, 0.12);
    g.lineWidth = 0.6;
    for (let x = 0; x < 256; x += 6) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 128); g.stroke(); }
    if (paper.metal) {
      for (let i = 0; i < 120; i++) {
        g.fillStyle = `rgba(255,${230 + R() * 25},${150 + R() * 80},${0.25 + R() * 0.5})`;
        const x = R() * 256, y = R() * 128, s = 2 + R() * 9;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + s, y + R() * 3); g.lineTo(x + s * 0.6, y + s * 0.8); g.closePath(); g.fill();
      }
    }
  }
  texCache.set("p" + paper.id, c);
  return c;
}

// Смесь: зерна сортов пропорционально граммам, добавки, табак
export function mixKey(spec) {
  return JSON.stringify([spec.strains, spec.addons, spec.method === "spliff" ? spec.tobacco : 0]);
}
export function mixPalette(spec) {
  const out = [];
  const total = spec.strains.reduce((a, s) => a + s.g, 0) || 1;
  for (const s of spec.strains) {
    const st = strainById(s.id);
    if (st) out.push({ c: hexToRgb(st.mix), w: s.g / total, pistil: hexToRgb(st.bud.pistil), frost: st.bud.frost });
  }
  if (!out.length) out.push({ c: [120, 140, 80], w: 1, pistil: [220, 130, 50], frost: 0.6 });
  return out;
}
export function mixTexture(spec) {
  const key = "m" + mixKey(spec);
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement("canvas");
  c.width = 256; c.height = 96;
  const g = c.getContext("2d");
  const R = rng(key.length * 31 + 7);
  const pal = mixPalette(spec);
  const pick = () => { let r = R(), acc = 0; for (const p of pal) { acc += p.w; if (r <= acc) return p; } return pal[pal.length - 1]; };
  const base = pal[0].c;
  g.fillStyle = shade(base, 0.45);
  g.fillRect(0, 0, 256, 96);
  const tob = spec.method === "spliff" ? (spec.tobacco || 0) / 100 : 0;
  for (let i = 0; i < 2600; i++) {
    const x = R() * 256, y = R() * 96;
    if (R() < tob) {
      g.strokeStyle = `rgba(${110 + R() * 50},${66 + R() * 30},${30 + R() * 20},0.95)`;
      g.lineWidth = 0.8 + R();
      const a = R() * Math.PI;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * (3 + R() * 6), y + Math.sin(a) * (3 + R() * 6)); g.stroke();
      continue;
    }
    const p = pick();
    g.fillStyle = shade(p.c, 0.6 + R() * 0.75);
    const s = 1.2 + R() * 3.2;
    g.beginPath();
    g.ellipse(x, y, s, s * (0.5 + R() * 0.5), R() * 3, 0, Math.PI * 2);
    g.fill();
    if (R() < 0.05) { g.fillStyle = shade(p.pistil, 0.8 + R() * 0.4); g.fillRect(x, y, 2.5, 1); }
    if (R() < 0.18 * p.frost) { g.fillStyle = "rgba(245,245,235,0.7)"; g.fillRect(x + 1, y, 1, 1); }
  }
  for (const id of spec.addons || []) {
    const a = ADDONS.find((x) => x.id === id);
    if (!a || !a.dot) continue;
    const col = hexToRgb(a.dot.c);
    for (let i = 0; i < a.dot.n * 2; i++) {
      g.fillStyle = shade(col, 0.75 + R() * 0.5);
      const s = a.dot.s * (0.6 + R());
      g.beginPath(); g.ellipse(R() * 256, R() * 96, s, s * 0.7, R() * 3, 0, Math.PI * 2); g.fill();
    }
  }
  texCache.set(key, c);
  return c;
}

// ——— геометрия ———
// Возвращает размеры джойнта в px для масштаба k (px на мм)
export function jointGeom(spec, k) {
  const sz = sizeOf(spec);
  let len = sz.len * k, R = sz.r * k;
  let r0 = R, r1 = R;
  if (spec.method === "cone" || spec.method === "spliff") { r0 = R * 0.72; r1 = R * 1.18; }
  if (spec.method === "blunt") { r0 = R * 1.25; r1 = R * 1.38; len *= 1.05; }
  const hasFilter = spec.filter && spec.filter !== "none";
  const fl = hasFilter ? Math.min(len * 0.2, 24 * k) : 0;
  return { len, r0, r1, fl, k };
}

function bodyPath(g, G, twist = 1, visLen = null) {
  const L = visLen ?? G.len;
  const r1 = G.r0 + (G.r1 - G.r0) * (L / G.len);
  g.beginPath();
  g.moveTo(0, -G.r0);
  g.lineTo(L, -r1);
  if (twist > 0 && visLen === null) {
    const tl = G.r1 * 1.6 * twist;
    g.quadraticCurveTo(L + tl * 0.35, -r1 * 0.95, L + tl * 0.7, -r1 * 0.22);
    g.lineTo(L + tl, 0);
    g.lineTo(L + tl * 0.7, r1 * 0.22);
    g.quadraticCurveTo(L + tl * 0.35, r1 * 0.95, L, r1);
  } else {
    g.lineTo(L, r1);
  }
  g.lineTo(0, G.r0);
  g.closePath();
}

const shCache = new Map();
function jointShadow(L, r1) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const key = `${Math.round(L)}|${Math.round(r1 * 2)}|${dpr}`;
  let c = shCache.get(key);
  if (c) return c;
  const blur = Math.max(2, r1 * 0.6), pad = blur * 3;
  const w = L * 1.04 + pad * 2, h = r1 + pad * 2;
  c = document.createElement("canvas");
  c.width = Math.ceil(w * dpr); c.height = Math.ceil(h * dpr);
  const x = c.getContext("2d");
  x.scale(dpr, dpr);
  x.shadowColor = "rgba(0,0,0,0.35)"; x.shadowBlur = blur * 2 * dpr; x.shadowOffsetX = 20000 * dpr;
  x.beginPath(); x.ellipse(w / 2 - 20000, h / 2, L * 0.52, r1 * 0.5, 0, 0, Math.PI * 2); x.fill();
  c._w = w; c._h = h;
  if (shCache.size > 24) shCache.delete(shCache.keys().next().value);
  shCache.set(key, c);
  return c;
}

// Рисует готовый джойнт. o: {x, y, k, angle, burn (0..1), alpha, appear (0..1 для топпингов), time, twist 0..1, ash — длина пепла}
export function drawJoint(g, spec, o) {
  const G = jointGeom(spec, o.k);
  const paper = paperOf(spec);
  const tex = paperTexture(paper);
  const mix = mixTexture(spec);
  const burn = o.burn || 0;
  const visLen = burn > 0 ? G.len * (1 - burn * 0.72) : null;
  const L = visLen ?? G.len;
  const appear = o.appear ?? 1;
  const t = o.time || 0;

  g.save();
  g.translate(o.x, o.y);
  g.rotate(o.angle || 0);
  g.translate(-G.len / 2, 0);
  g.globalAlpha = o.alpha ?? 1;

  // тень на столе (размытый спрайт из кэша — дешевле, чем filter: blur каждый кадр)
  const sc = jointShadow(L, G.r1);
  g.drawImage(sc, L / 2 - sc._w / 2, G.r1 * 1.25 - sc._h / 2, sc._w, sc._h);

  // стеклянный типс торчит наружу
  if (spec.filter === "glass") drawGlassTip(g, G, -G.r0 * 2.2);

  bodyPath(g, G, (spec.method === "blunt" ? 0.35 : 1) * (o.twist ?? 1), visLen);
  g.save();
  g.clip();
  const pat = g.createPattern(tex, "repeat");
  g.fillStyle = pat;
  g.fillRect(-10, -G.r1 * 2, L + G.r1 * 3, G.r1 * 4);
  // смесь просвечивает
  if (paper.see > 0) {
    g.globalAlpha = (o.alpha ?? 1) * paper.see;
    const mp = g.createPattern(mix, "repeat");
    g.fillStyle = mp;
    g.fillRect(G.fl, -G.r1 * 2, L + G.r1 * 3, G.r1 * 4);
    g.globalAlpha = o.alpha ?? 1;
  }
  // сквозь тонкую бумагу виден картонный фильтр: крафт и спиральная кромка (а не «трубка»)
  if (G.fl > 0 && paper.see > 0.3 && (spec.filter === "crutch" || spec.filter === "spiral")) {
    g.globalAlpha = (o.alpha ?? 1) * Math.min(0.9, paper.see + 0.1);
    g.fillStyle = "#d9c69c";
    g.fillRect(0, -G.r1 * 2, G.fl, G.r1 * 4);
    g.strokeStyle = "rgba(120,96,58,0.55)"; g.lineWidth = Math.max(0.6, G.k * 0.22);
    for (let i = -1; i < 4; i++) { g.beginPath(); g.moveTo(i * G.fl * 0.32, G.r0 * 1.1); g.lineTo(i * G.fl * 0.32 + G.fl * 0.38, -G.r0 * 1.1); g.stroke(); }
    g.globalAlpha = o.alpha ?? 1;
  }
  // фильтр под бумагой чуть темнее/светлее (под непрозрачным листом его не видно)
  if (G.fl > 0 && paper.see > 0) {
    g.fillStyle = "rgba(255,255,255,0.08)";
    g.fillRect(0, -G.r1 * 2, G.fl, G.r1 * 4);
    g.fillStyle = "rgba(0,0,0,0.06)";
    g.fillRect(G.fl - 1, -G.r1 * 2, 1.2, G.r1 * 4);
  }
  // шов
  g.strokeStyle = "rgba(0,0,0,0.12)";
  g.lineWidth = Math.max(0.6, G.k * 0.25);
  g.beginPath(); g.moveTo(0, -G.r0 * 0.35); g.lineTo(L, -(G.r0 + (G.r1 - G.r0) * L / G.len) * 0.35); g.stroke();

  // топпинги
  drawToppings(g, spec, G, L, appear, t);

  // цилиндрическая светотень
  const sg = g.createLinearGradient(0, -G.r1 * 1.05, 0, G.r1 * 1.05);
  if (paper.metal) {
    sg.addColorStop(0, "rgba(60,35,0,0.55)");
    sg.addColorStop(0.22, "rgba(255,250,210,0.75)");
    sg.addColorStop(0.42, "rgba(255,215,90,0.0)");
    sg.addColorStop(0.75, "rgba(90,55,0,0.25)");
    sg.addColorStop(1, "rgba(40,20,0,0.65)");
  } else if (paper.glass) {
    sg.addColorStop(0, "rgba(0,0,0,0.4)");
    sg.addColorStop(0.2, "rgba(255,255,255,0.4)");
    sg.addColorStop(0.3, "rgba(255,255,255,0.04)");
    sg.addColorStop(0.8, "rgba(255,255,255,0.12)");
    sg.addColorStop(1, "rgba(0,0,0,0.45)");
  } else {
    // бумага матовая: широкий мягкий свет, без узкого блика
    sg.addColorStop(0, "rgba(0,0,0,0.34)");
    sg.addColorStop(0.28, "rgba(255,252,240,0.16)");
    sg.addColorStop(0.5, "rgba(255,255,255,0)");
    sg.addColorStop(0.82, "rgba(0,0,0,0.16)");
    sg.addColorStop(1, "rgba(0,0,0,0.46)");
  }
  g.fillStyle = sg;
  g.fillRect(-10, -G.r1 * 1.4, L + G.r1 * 3, G.r1 * 2.8);
  g.restore();

  // торец фильтра
  drawFilterEnd(g, spec, G, mix);
  if (spec.filter === "wood" && spec.method !== "bong") drawWoodTip(g, G);

  // прогоревший конец
  if (burn > 0) drawEmber(g, G, L, t, o.puff || 0, mix, o.ash);

  g.restore();
  return G;
}

function drawGlassTip(g, G, x0) {
  const r = G.r0 * 0.92;
  const x1 = G.fl * 0.9;
  const gr = g.createLinearGradient(0, -r, 0, r);
  gr.addColorStop(0, "rgba(180,230,255,0.55)");
  gr.addColorStop(0.2, "rgba(255,255,255,0.85)");
  gr.addColorStop(0.35, "rgba(200,240,255,0.18)");
  gr.addColorStop(0.85, "rgba(160,220,255,0.25)");
  gr.addColorStop(1, "rgba(120,200,255,0.6)");
  g.fillStyle = gr;
  g.beginPath();
  g.roundRect(x0, -r, x1 - x0, r * 2, r * 0.5);
  g.fill();
  g.strokeStyle = "rgba(220,250,255,0.7)";
  g.lineWidth = 1;
  g.stroke();
  g.fillStyle = "rgba(255,255,255,0.35)";
  g.beginPath(); g.ellipse(x0 + r * 0.25, 0, r * 0.22, r * 0.8, 0, 0, Math.PI * 2); g.fill();
}

// деревянный мундштук: сужается к губам, продольные волокна, торец с отверстием
function drawWoodTip(g, G) {
  const r0 = G.r0 * 0.62, r1 = G.r0 * 0.5, p = Math.max(G.r0 * 1.15, 3);
  const ex = (r) => Math.max(1.2, r * 0.32);
  g.save();
  const gr = g.createLinearGradient(0, -r0, 0, r0);
  gr.addColorStop(0, "#5e3a1c"); gr.addColorStop(0.24, "#d9a76e"); gr.addColorStop(0.5, "#a87444"); gr.addColorStop(1, "#4a2a12");
  g.beginPath();
  g.moveTo(0, -r0); g.lineTo(-p, -r1);
  g.ellipse(-p, 0, ex(r1), r1, 0, -Math.PI / 2, Math.PI / 2, true);
  g.lineTo(0, r0); g.closePath();
  g.fillStyle = gr; g.fill();
  g.save(); g.clip();
  g.strokeStyle = "rgba(70,38,14,0.35)"; g.lineWidth = Math.max(0.5, G.r0 * 0.04);
  for (let i = -3; i <= 3; i++) {
    const y0 = i * r0 * 0.27, y1 = i * r1 * 0.27;
    g.beginPath(); g.moveTo(1, y0); g.bezierCurveTo(-p * 0.35, y0 + r0 * 0.06, -p * 0.7, y1 - r1 * 0.06, -p - 1, y1); g.stroke();
  }
  // кольцо-упор у обёртки
  g.strokeStyle = "rgba(50,26,8,0.45)"; g.lineWidth = Math.max(0.6, G.r0 * 0.06);
  g.beginPath(); g.ellipse(-p * 0.16, 0, ex(r0), r0 * 0.98, 0, -Math.PI / 2, Math.PI / 2, true); g.stroke();
  g.restore();
  // торец у губ
  g.fillStyle = "#c08a52"; g.beginPath(); g.ellipse(-p, 0, ex(r1), r1, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "rgba(60,32,10,0.6)"; g.lineWidth = Math.max(0.5, G.r0 * 0.04); g.stroke();
  g.fillStyle = "#2a1709"; g.beginPath(); g.ellipse(-p, 0, ex(r1) * 0.42, r1 * 0.42, 0, 0, Math.PI * 2); g.fill();
  g.restore();
}

function drawFilterEnd(g, spec, G, mix) {
  const r = G.r0;
  const rx = Math.max(1.5, r * 0.32);
  g.save();
  g.beginPath();
  g.ellipse(0, 0, rx, r, 0, 0, Math.PI * 2);
  g.clip();
  const f = spec.filter;
  if (spec.method === "bong") { g.restore(); return; }
  if (f === "crutch" || f === "spiral") {
    // матовый крафт-картон; торец чуть утоплен — тень по кромке
    g.fillStyle = "#dcc9a0";
    g.fillRect(-rx, -r, rx * 2, r * 2);
    const ao = g.createRadialGradient(0, 0, r * 0.45, 0, 0, r * 1.02);
    ao.addColorStop(0, "rgba(60,40,15,0)"); ao.addColorStop(1, "rgba(60,40,15,0.45)");
    g.save(); g.scale(rx / r, 1); g.fillStyle = ao; g.fillRect(-r, -r, r * 2, r * 2); g.restore();
    g.strokeStyle = "#8a7550";
    g.lineWidth = Math.max(0.6, r * 0.1);
    g.beginPath();
    if (f === "crutch") {
      // «W»: гармошка в середине, концы картонки обвивают её
      const zz = () => { g.moveTo(-rx * 0.1, -r * 0.62); for (let i = 0; i <= 4; i++) g.lineTo((i % 2 ? rx * 0.5 : -rx * 0.5), -r * 0.62 + (i * r * 1.24) / 4); };
      zz(); g.stroke();
      g.strokeStyle = "rgba(255,246,220,0.55)"; g.lineWidth = Math.max(0.4, r * 0.04);
      g.beginPath(); g.save(); g.translate(-r * 0.03, -r * 0.04); zz(); g.restore(); g.stroke();
      g.strokeStyle = "#8a7550"; g.lineWidth = Math.max(0.5, r * 0.07);
      g.beginPath(); g.ellipse(0, 0, rx * 0.86, r * 0.86, 0, Math.PI * 0.15, Math.PI * 1.85);
    } else {
      for (let a = 0; a < 14; a += 0.2) {
        const rr = (a / 14) * 0.9;
        const x = Math.cos(a) * rx * rr, y = Math.sin(a) * r * rr;
        a ? g.lineTo(x, y) : g.moveTo(x, y);
      }
    }
    g.stroke();
  } else if (f === "carbon") {
    g.fillStyle = "#1a1a1a"; g.fillRect(-rx, -r, rx * 2, r * 2);
    g.fillStyle = "#f2f2f2"; g.beginPath(); g.ellipse(0, 0, rx * 0.85, r * 0.85, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#222"; g.beginPath(); g.ellipse(0, 0, rx * 0.5, r * 0.5, 0, 0, Math.PI * 2); g.fill();
  } else if (f === "wood") {
    // торец обёртки вокруг типса: кромка бумаги/листа и тень внутри (сам типс — drawWoodTip)
    const pb = hexToRgb(paperOf(spec).base);
    g.fillStyle = shade(pb, 0.92); g.fillRect(-rx, -r, rx * 2, r * 2);
    g.fillStyle = shade(pb, 0.42); g.beginPath(); g.ellipse(0, 0, rx * 0.8, r * 0.8, 0, 0, Math.PI * 2); g.fill();
  } else if (f === "glass") {
    g.fillStyle = "rgba(200,240,255,0.25)"; g.fillRect(-rx, -r, rx * 2, r * 2);
  } else {
    g.fillStyle = g.createPattern(mix, "repeat"); g.fillRect(-rx, -r, rx * 2, r * 2);
    g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(-rx, -r, rx * 2, r * 2);
  }
  g.restore();
  g.strokeStyle = "rgba(0,0,0,0.25)";
  g.lineWidth = 0.8;
  g.beginPath(); g.ellipse(0, 0, rx, r, 0, 0, Math.PI * 2); g.stroke();
}

function drawToppings(g, spec, G, L, appear, t) {
  const tops = spec.toppings || [];
  const R = rng(91);
  const rAt = (x) => G.r0 + (G.r1 - G.r0) * (x / G.len);
  tops.forEach((id, idx) => {
    const a = clamp(appear * tops.length - idx, 0, 1);
    if (a <= 0) return;
    g.save();
    g.globalAlpha *= a;
    if (id === "glaze") {
      g.fillStyle = "rgba(190,110,20,0.28)";
      g.fillRect(G.fl, -G.r1 * 2, L, G.r1 * 4);
      g.fillStyle = "rgba(255,240,200,0.5)";
      g.fillRect(G.fl, -G.r1 * 0.62, L, Math.max(1, G.r1 * 0.12));
    }
    if (id === "rails") {
      g.strokeStyle = "rgba(225,150,30,0.85)";
      g.lineWidth = Math.max(1.4, G.r1 * 0.22);
      const step = G.r1 * 3.2;
      for (let x = G.fl - step; x < L; x += step) {
        g.beginPath(); g.moveTo(x, -G.r1 * 1.2); g.lineTo(x + step * 0.9, G.r1 * 1.2); g.stroke();
      }
      g.strokeStyle = "rgba(255,230,150,0.6)";
      g.lineWidth = Math.max(0.5, G.r1 * 0.06);
      for (let x = G.fl - step; x < L; x += step) {
        g.beginPath(); g.moveTo(x - 0.5, -G.r1 * 1.2); g.lineTo(x + step * 0.9 - 0.5, G.r1 * 1.2); g.stroke();
      }
    }
    if (id === "twax") {
      const x0 = G.fl + (L - G.fl) * 0.5, x1 = G.fl + (L - G.fl) * 0.78;
      g.fillStyle = "rgba(196,140,50,0.75)";
      g.fillRect(x0, -G.r1 * 2, x1 - x0, G.r1 * 4);
      for (let i = 0; i < (x1 - x0) * 6; i++) {
        const x = x0 + R() * (x1 - x0), y = (R() * 2 - 1) * rAt(x);
        g.fillStyle = R() < 0.5 ? "rgba(240,230,190,0.95)" : "rgba(214,196,140,0.95)";
        g.fillRect(x, y, 1 + R() * 1.4, 1 + R() * 1.4);
      }
    }
    if (id === "gold") {
      for (let i = 0; i < L / 3; i++) {
        const x = G.fl + R() * (L - G.fl), r = rAt(x), y = (R() * 2 - 1) * r * 0.9, s = (1.5 + R() * 4) * (G.k / 3);
        const tw = 0.5 + 0.5 * Math.sin(t * 6 + i);
        g.fillStyle = `rgba(255,${200 + tw * 50},${80 + tw * 120},0.95)`;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + s, y + s * 0.3 * (R() - 0.5)); g.lineTo(x + s * 0.5, y + s * 0.8); g.closePath(); g.fill();
      }
    }
    if (id === "petals") {
      for (let i = 0; i < L / (G.r1 * 0.9); i++) {
        const x = G.fl + R() * (L - G.fl), y = (R() * 2 - 1) * rAt(x) * 0.8;
        g.fillStyle = `rgba(${200 + R() * 50},${40 + R() * 40},${80 + R() * 40},0.85)`;
        g.beginPath(); g.ellipse(x, y, G.r1 * (0.5 + R() * 0.5), G.r1 * (0.3 + R() * 0.3), R() * 3, 0, Math.PI * 2); g.fill();
      }
    }
    if (id === "uv") {
      const cols = ["#ff2bd6", "#39ff14", "#00e5ff", "#fff200"];
      cols.forEach((c, ci) => {
        g.strokeStyle = c;
        g.shadowColor = c; g.shadowBlur = 6;
        g.lineWidth = Math.max(1, G.r1 * 0.14);
        g.beginPath();
        for (let x = G.fl; x <= L; x += 2) {
          const y = Math.sin(x / (G.r1 * 1.6) + ci * 1.6 + t * 1.5) * G.r1 * 0.55 + (ci - 1.5) * G.r1 * 0.22;
          x === G.fl ? g.moveTo(x, y) : g.lineTo(x, y);
        }
        g.stroke();
      });
      g.shadowBlur = 0;
    }
    g.restore();
  });
}

function drawEmber(g, G, L, t, puff, mix, ashK = 1.1) {
  const r = G.r0 + (G.r1 - G.r0) * (L / G.len);
  const ash = r * Math.max(0.08, ashK);
  // пепел: серый столбик с кольцами прогара, светлеет к кончику
  const ag = g.createLinearGradient(L, -r, L, r);
  ag.addColorStop(0, "#575757"); ag.addColorStop(0.26, "#dcdcd6"); ag.addColorStop(0.5, "#b4b4ae"); ag.addColorStop(1, "#3c3c3c");
  g.fillStyle = ag;
  g.beginPath();
  g.moveTo(L - 1, -r * 0.98);
  g.lineTo(L + ash * 0.78, -r * 0.9);
  g.quadraticCurveTo(L + ash * 1.04, -r * 0.82, L + ash * 1.08, 0);
  g.quadraticCurveTo(L + ash * 1.04, r * 0.82, L + ash * 0.78, r * 0.9);
  g.lineTo(L - 1, r * 0.98);
  g.closePath();
  g.fill();
  g.save();
  g.clip();
  const tipG = g.createLinearGradient(L, 0, L + ash * 1.1, 0);
  tipG.addColorStop(0, "rgba(40,40,40,0.35)"); tipG.addColorStop(0.35, "rgba(0,0,0,0)"); tipG.addColorStop(1, "rgba(255,255,250,0.28)");
  g.fillStyle = tipG; g.fillRect(L - 2, -r, ash * 1.2 + 4, r * 2);
  g.strokeStyle = "rgba(38,38,38,0.38)"; g.lineWidth = 0.6;
  const rings = Math.max(1, Math.round(ash / Math.max(2, r * 0.45)));
  for (let i = 1; i <= rings; i++) { const x = L + (ash * i) / (rings + 1); g.beginPath(); g.moveTo(x, -r); g.quadraticCurveTo(x + r * 0.12, 0, x, r); g.stroke(); }
  g.restore();
  // уголёк
  const flick = 0.75 + 0.25 * Math.sin(t * 13) * Math.sin(t * 7.3) + puff * 0.6;
  g.save();
  g.globalCompositeOperation = "lighter";
  const eR = r * 2.6 * (0.85 + puff * 0.45);
  const eg = g.createRadialGradient(L + ash * 0.3, 0, 0, L + ash * 0.3, 0, eR);
  eg.addColorStop(0, `rgba(255,220,120,${0.8 * flick})`);
  eg.addColorStop(0.2, `rgba(255,110,30,${0.5 * flick})`);
  eg.addColorStop(0.55, `rgba(255,60,10,${0.14 * flick})`);
  eg.addColorStop(1, "rgba(255,40,0,0)");
  g.fillStyle = eg;
  g.beginPath(); g.arc(L + ash * 0.3, 0, eR, 0, Math.PI * 2); g.fill();
  g.restore();
  g.fillStyle = `rgba(255,${120 + 80 * flick},40,${0.85})`;
  g.beginPath(); g.ellipse(L + 1, 0, Math.max(ash * 0.25, r * 0.22), r * 0.92, 0, 0, Math.PI * 2); g.fill();
  // обугленная кромка бумаги
  g.fillStyle = "rgba(30,15,5,0.75)";
  g.fillRect(L - r * 0.5, -r, r * 0.5, r * 2);
}

// ——— бонг ———
export function drawBowl(g, spec, o) {
  const s = o.s;
  g.save();
  g.translate(o.x, o.y);
  // стекло
  const gr = g.createLinearGradient(-s, 0, s, 0);
  gr.addColorStop(0, "rgba(120,220,255,0.35)");
  gr.addColorStop(0.25, "rgba(255,255,255,0.7)");
  gr.addColorStop(0.4, "rgba(150,230,255,0.15)");
  gr.addColorStop(1, "rgba(80,200,255,0.4)");
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(-s, -s * 0.2); g.lineTo(s, -s * 0.2); g.lineTo(s * 0.32, s * 0.7); g.lineTo(s * 0.18, s * 1.4); g.lineTo(-s * 0.18, s * 1.4); g.lineTo(-s * 0.32, s * 0.7);
  g.closePath(); g.fill();
  g.strokeStyle = "rgba(220,250,255,0.8)"; g.lineWidth = 1.5; g.stroke();
  // смесь горкой
  const fill = o.fill ?? 1;
  if (fill > 0) {
    g.save();
    g.beginPath(); g.ellipse(0, -s * 0.2, s * 0.98, s * 0.28, 0, 0, Math.PI * 2); g.clip();
    g.restore();
    g.fillStyle = g.createPattern(mixTexture(spec), "repeat");
    g.beginPath();
    g.ellipse(0, -s * 0.2, s * 0.95, s * 0.26, 0, 0, Math.PI);
    g.quadraticCurveTo(0, -s * 0.2 - s * 0.7 * fill, s * 0.95, -s * 0.2);
    g.fill();
    g.fillStyle = "rgba(255,255,255,0.12)";
    g.beginPath(); g.ellipse(-s * 0.2, -s * 0.2 - s * 0.35 * fill, s * 0.4, s * 0.12, -0.2, 0, Math.PI * 2); g.fill();
  }
  g.strokeStyle = "rgba(220,250,255,0.9)"; g.lineWidth = 2;
  g.beginPath(); g.ellipse(0, -s * 0.2, s, s * 0.28, 0, 0, Math.PI * 2); g.stroke();
  if (o.burn) {
    g.save(); g.globalCompositeOperation = "lighter";
    const eg = g.createRadialGradient(0, -s * 0.45, 0, 0, -s * 0.45, s * 0.9);
    const fl = 0.7 + 0.3 * Math.sin((o.time || 0) * 12) + (o.puff || 0) * 0.5;
    eg.addColorStop(0, `rgba(255,200,80,${0.9 * fl})`); eg.addColorStop(0.4, `rgba(255,70,10,${0.5 * fl})`); eg.addColorStop(1, "rgba(255,0,0,0)");
    g.fillStyle = eg; g.beginPath(); g.arc(0, -s * 0.45, s * 0.9, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  g.restore();
}

// ——— дым ———
// Клубы (частицы в вихревом поле) + тонкая завивающаяся нить от уголька (wisp).
// draw(g, light) — light {x, y, k}: уголёк подсвечивает дым снизу тёплым.
export class Smoke {
  constructor(max = 320) { this.p = []; this.w = []; this.t = 0; this.max = max; }
  emit(x, y, n, power = 1, dir = null) {
    for (let i = 0; i < n; i++) {
      if (this.p.length >= this.max) this.p.shift();
      this.p.push({
        x: x + (Math.random() - 0.5) * 4 * power, y,
        vx: dir ? dir.vx * (0.6 + Math.random() * 0.8) + (Math.random() - 0.5) * 20 : (Math.random() - 0.4) * 14 * power,
        vy: dir ? dir.vy * (0.6 + Math.random() * 0.8) : -(16 + Math.random() * 24) * power,
        r: (3 + Math.random() * 5) * (dir ? 1.8 : 1), a: 0.2 + Math.random() * 0.14, life: 0, max: 2.8 + Math.random() * 3.2, ph: Math.random() * 6.28,
      });
    }
  }
  wisp(x, y) {
    this.w.push({ x, y, vx: 0, life: 0, at: this.t });
    if (this.w.length > 220) this.w.shift();
  }
  step(dt) {
    this.t += dt;
    const t = this.t;
    for (const s of this.p) {
      s.life += dt;
      // вихревое поле — сумма синусов даёт завитки
      const fx = Math.sin(s.y * 0.034 + t * 1.25 + s.ph) * 16 + Math.sin(s.y * 0.011 - t * 0.7) * 9;
      s.vx += (fx - s.vx) * dt * 0.9;
      s.vy -= 5 * dt;
      s.vy *= 1 - dt * 0.32;
      s.x += s.vx * dt; s.y += s.vy * dt;
      s.r += dt * (7 + s.r * 0.42);
    }
    this.p = this.p.filter((s) => s.life < s.max);
    for (const q of this.w) {
      q.life += dt;
      const fx = Math.sin(q.y * 0.046 + t * 1.7) * 13 + Math.sin(q.y * 0.017 - t * 0.9 + 1.3) * 9;
      q.vx += (fx * Math.min(1, q.life * 0.8) - q.vx) * dt * 2.2;
      q.x += q.vx * dt;
      q.y -= (24 + q.life * 7) * dt;
    }
    this.w = this.w.filter((q) => q.life < 3.4);
  }
  draw(g, light) {
    const warmAt = (x, y) => {
      if (!light) return 0;
      const d = Math.hypot(x - light.x, y - light.y);
      return clamp(1 - d / (90 * (light.r || 1)), 0, 1) * (light.k ?? 1);
    };
    for (const s of this.p) {
      const a = s.a * (1 - s.life / s.max) * Math.min(1, s.life * 6 + 0.2);
      const w = warmAt(s.x, s.y);
      const c = [Math.round(lerp(212, 255, w)), Math.round(lerp(216, 172, w)), Math.round(lerp(228, 118, w))].join(",");
      const gr = g.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r);
      gr.addColorStop(0, `rgba(${c},${a})`);
      gr.addColorStop(0.55, `rgba(${c},${a * 0.45})`);
      gr.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = gr;
      g.beginPath(); g.arc(s.x, s.y, s.r, 0, Math.PI * 2); g.fill();
    }
    // нить дыма: соединяем соседние точки, рвём на паузах
    if (this.w.length > 1) {
      g.save();
      g.lineCap = "round";
      for (const pass of [[2.6, 0.09], [1, 0.32]]) {
        for (let i = 1; i < this.w.length; i++) {
          const a = this.w[i - 1], b = this.w[i];
          if (b.at - a.at > 0.12) continue;
          const life = (a.life + b.life) / 2;
          const al = pass[1] * (1 - life / 3.4) * Math.min(1, life * 5);
          if (al <= 0.004) continue;
          const w = warmAt(b.x, b.y);
          g.strokeStyle = `rgba(${Math.round(lerp(220, 255, w))},${Math.round(lerp(224, 180, w))},${Math.round(lerp(236, 130, w))},${al})`;
          g.lineWidth = (0.7 + life * 2.6) * pass[0];
          g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
        }
      }
      g.restore();
    }
  }
}

// ——— анимация скрутки ———
// Таймлайн джойнта (с): бумага → гриндер → фильтр → засыпка → добавки → пальцы
// формуют «колбаску» → подворот → прокатка к клеевой полоске → лизнуть → подъём →
// твист пальцами → трамбовка ручкой → топпинги. Бонг: гриндер → чаша → добавки.
// Звук слушает события roll:cue (sfx.js) — сцена шлёт их точно по таймлайну.
const TLJ = { paper: [0.1, 1.0], grind: [0.6, 3.4], filter: [1.4, 3.3], pour: [3.4, 6.2], add: [5.6, 6.8], shape: [6.8, 7.7], tuck: [7.7, 8.6], roll: [8.6, 9.9], lick: [9.9, 10.6], lift: [10.6, 11.4], twist: [11.4, 12.2], pack: [12.2, 13.2], top: [13.2, 14.5] };
const TAPS = [0.3, 0.52, 0.74]; // моменты тычков ручкой внутри фазы pack
const CALM = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export class RollScene {
  constructor(canvas, spec, { onPhase, onDone, inset } = {}) {
    this.c = canvas;
    this.inset = inset; // () => px сверху, занятые подписью: сцена строится ниже неё
    this.g = canvas.getContext("2d");
    this.spec = spec;
    this.onPhase = onPhase || (() => {});
    this.onDone = onDone || (() => {});
    this.t = 0;
    this.time = 0;
    this.calm = CALM;
    this.speed = CALM ? 1.8 : 1;
    this.phase = "";
    this.done = false;
    this.lit = false;
    this.ignited = false;
    this.puff = 0;
    this.burn = 0;
    this.ashK = 0;
    this.smoke = new Smoke(CALM ? 120 : 320);
    this.sparks = new Sparks();
    this.flakes = new AshFlakes();
    this.bong = spec.method === "bong";
    this.hasTops = !this.bong && (spec.toppings || []).length > 0;
    this.T = this.bong ? 8.2 : this.hasTops ? 14.6 : 13.4;
    this.lightT = null; this.puffT = null; this.bongT = null; this.flickT = null;
    this.bubbles = [];
    this.agit = 0;
    this.chamber = { top: 0, bottom: 0, dens: 0 };
    this.finalAngle = 0; this.finalScale = 1;
    this.resize();
    this.prep();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }
  destroy() { cancelAnimationFrame(this.raf); this.dead = true; this.cue("stop"); }
  cue(name, data) { emit("roll:cue", { name, scene: this, ...(data || {}) }); }
  resize() {
    // dprCap ставит shell.js: бюджет пикселей + снижение, если кадры не успевают
    const dpr = this.dprCap || Math.min(2, window.devicePixelRatio || 1);
    const r = this.c.getBoundingClientRect();
    this.W = r.width; this.H = r.height;
    // рабочая область — под полосой подписи (не больше 40% высоты)
    this.top = Math.max(0, Math.min(this.H * 0.4, this.inset ? +this.inset() || 0 : 0));
    this.Hs = this.H - this.top; this.cy0 = this.top + this.Hs * 0.5;
    this.c.width = Math.round(r.width * dpr); this.c.height = Math.round(r.height * dpr);
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.layout();
  }
  // раскладка под текущий размер холста: масштаб, бумага, гриндер, полоса горки.
  // Поворот/ресайз посреди скрутки: уже насыпанное переносится в новые координаты.
  layout() {
    const sp = this.spec, sz = sizeOf(sp), blunt = sp.method === "blunt";
    const old = this.paper && this.grains ? { P: this.paper, bandY: this.bandY, gs: this.gs } : null;
    const phU = blunt ? 56 : 44;
    // бумага — ~82% ширины (телефон), но не выше трети рабочей высоты (широкий экран)
    this.k = Math.min((this.W * 0.82) / (sz.len * (blunt ? 1.05 : 1)), (this.Hs * 0.34) / phU);
    const G = (this.G = jointGeom(sp, this.k));
    // зёрна — мелкий помол при любом размере сцены: размер растёт медленнее масштаба, число — по площади
    this.gs = clamp(this.k / 3.2, 0.8, 1.3);
    // готовый джойнт при подъёме подрастает, но не шире ~84% сцены
    this.liftK = clamp((this.W * 0.84) / (G.len + G.r1 * 2.4), 1, 1.25);
    const pw = G.len, ph = phU * this.k;
    // блок «гриндер + зазор + бумага» — по центру рабочей области, чуть выше середины
    const r = Math.min(this.W * 0.15, this.Hs * 0.13);
    const gap = Math.max(18, this.Hs * 0.07);
    const yb = this.top + Math.max(8, (this.Hs - (2 * r + gap + ph)) * 0.46);
    this.grinder = { x: this.W * 0.5, y: yb + r, r };
    // бумага (вид сверху), клеевая полоска — у верхнего края
    this.paper = { x: this.W / 2 - pw / 2, y: yb + 2 * r + gap, w: pw, h: ph };
    this.bandY = this.paper.y + ph * 0.66;
    this.gumH = ph * 0.1;
    if (!old) return;
    const sx = pw / old.P.w, sy = ph / old.P.h, ks = this.gs / old.gs;
    const mx = (x) => this.paper.x + (x - old.P.x) * sx, my = (y) => this.bandY + (y - old.bandY) * sy;
    for (const q of this.grains) { q.x = mx(q.x); q.y = my(q.y); q.s *= ks; for (let i = 0; i < q.poly.length; i++) q.poly[i] *= ks; }
    for (const e of this.extras || []) if (!e.rail) { e.x = mx(e.x); e.y = my(e.y); e.s *= ks; }
    if (this.rollY != null) this.rollY = this.paper.y + (this.rollY - old.P.y) * sy;
    this.pileKey = null;
  }
  prep() {
    const sp = this.spec;
    const R = rng(4242);
    const k = this.k, G = this.G, pw = this.paper.w;
    // зёрна: объём горки запечён в цвет (верх светлее, края и низ темнее)
    const pal = mixPalette(sp);
    const pick = () => { let r = R(), acc = 0; for (const p of pal) { acc += p.w; if (r <= acc) return p; } return pal[pal.length - 1]; };
    const tob = sp.method === "spliff" ? (sp.tobacco || 0) / 100 : 0;
    const totalG = sp.strains.reduce((a, s) => a + s.g, 0);
    // мельче и гуще — как помол; на большой сцене зёрен больше, а не крупнее
    const area = clamp((k / 2.6) ** 2, 1, 4);
    const N = Math.round(Math.min(5200, clamp(800 + totalG * 600, 800, 2400) * area) * (this.calm ? 0.5 : 1));
    this.grains = [];
    for (let i = 0; i < N; i++) {
      const u = R();
      const x = this.paper.x + G.fl + u * (pw - G.fl) * 0.98;
      const half = (G.r0 + (G.r1 - G.r0) * ((x - this.paper.x) / pw)) * 2.1;
      const y = this.bandY + ((R() + R() + R() - 1.5) / 1.5) * half;
      const isTob = R() < tob;
      const p = pick();
      const d = clamp((y - this.bandY) / half, -1, 1);
      const lf = 1.06 - 0.24 * d - 0.3 * d * d;
      // яркость — одним множителем на зерно (по-канальный разброс давал «посыпку»), чуть к оливковому
      const f = 0.62 + R() * 0.6, lum = (p.c[0] + p.c[1] + p.c[2]) / 3;
      const base = isTob ? [120 + R() * 40, 72 + R() * 25, 34] : p.c.map((v, ci) => (v * 0.72 + lum * 0.18 + [104, 112, 64][ci] * 0.1) * f);
      const col = base.map((v) => Math.round(clamp(v * lf, 0, 255)));
      const thread = !isTob && R() < 0.06; // обрывок рыльца
      const s0 = (isTob ? 1.4 : 0.7 + R() * 1.25) * this.gs;
      // неровный обломок: 4–6 вершин вокруг центра
      const nv = 4 + Math.floor(R() * 3), poly = [];
      for (let v = 0; v < nv; v++) { const an = (v / nv) * Math.PI * 2 + R() * 0.8, rr = s0 * (0.55 + R() * 0.6); poly.push(Math.cos(an) * rr, Math.sin(an) * rr * 0.75); }
      this.grains.push({
        x, y, s: s0, c: `rgb(${col.join(",")})`, tob: isTob, a: R() * 3, o: R(), poly,
        thread: thread ? `rgb(${p.pistil.map((v) => Math.round(v * (0.55 + R() * 0.35))).join(",")})` : null,
        hl: !isTob && R() < 0.22 ? `rgba(${col.map((v) => Math.min(255, v + 40)).join(",")},0.3)` : null, frost: !isTob && R() < 0.2 * p.frost,
      });
    }
    this.grains.sort((a, b) => a.o - b.o);
    // добавки
    this.extras = [];
    for (const id of sp.addons || []) {
      const a = ADDONS.find((x) => x.id === id);
      if (!a) continue;
      if (a.rail) { this.extras.push({ rail: a.rail, id }); continue; }
      if (!a.dot) continue;
      const col = hexToRgb(a.dot.c);
      for (let i = 0; i < a.dot.n * (this.calm ? 0.5 : 1); i++) {
        const gx = this.grains[Math.floor(R() * this.grains.length)];
        this.extras.push({ x: gx.x + (R() - 0.5) * 6, y: gx.y + (R() - 0.5) * 4, s: a.dot.s * (0.6 + R()) * this.gs, c: shade(col, 0.75 + R() * 0.5), o: R(), id });
      }
    }
    // бутоны для гриндера
    this.chips = [];
    sp.strains.forEach((s, i) => {
      const st = strainById(s.id);
      if (!st) return;
      const n = clamp(Math.round(s.g * 3), 1, 5);
      for (let j = 0; j < n; j++) this.chips.push({ img: budThumb(st, 120), dx: (R() - 0.5) * this.grinder.r, delay: 0.2 + (i * n + j) * 0.18, rot: R() * 6, s: 0.55 + R() * 0.35 });
    });
    // звуковые метки по таймлайну
    const C = [];
    const at = (time, name, data) => C.push([time, name, data]);
    const v = this.speed;
    const drops = this.chips.map((c) => 0.6 + c.delay + 0.5).filter((x) => x < 1.9);
    drops.forEach((x) => at(x, "drop"));
    if (this.bong) {
      at(1.1, "lid");
      for (let x = 1.16; x < 3.06; x += 0.085) at(x, "crunch", { k: 1 - ((x - 1.1) / 2) * 0.6 });
      at(3.2, "lidOpen");
      at(3.6, "pour", { dur: 2.6 / v }); at(6.2, "pourEnd");
      if ((sp.addons || []).length) at(5.8, "sprinkle", { dur: 1.4 / v });
    } else {
      at(0.12, "paper");
      at(1.3, "lid");
      for (let x = 1.36; x < 3.26; x += 0.085) at(x, "crunch", { k: 1 - ((x - 1.3) / 2) * 0.6 });
      at(3.3, "lidOpen");
      const f = sp.filter, F0 = TLJ.filter[0], FD = TLJ.filter[1] - F0;
      if (f === "crutch") [0.38, 0.45, 0.52, 0.59].forEach((u) => at(F0 + FD * u, "fold"));
      if (f === "crutch" || f === "spiral") at(F0 + FD * 0.64, "rustle", { dur: 0.5 / v, k: 0.45 });
      if (f === "glass" || f === "wood" || f === "carbon") at(F0 + FD * 0.62, "tip", { glass: f === "glass" });
      at(3.4, "pour", { dur: 2.8 / v }); at(6.2, "pourEnd");
      if ((sp.addons || []).length) at(5.6, "sprinkle", { dur: 1.2 / v });
      at(6.85, "rustle", { dur: 0.8 / v, k: 0.45 });
      at(7.7, "rustle", { dur: 0.9 / v, k: 0.8 });
      at(8.6, "rustle", { dur: 1.3 / v, k: 1 });
      at(9.95, "lick"); at(10.45, "seal"); at(10.62, "lift");
      at(11.4, "twist", { dur: 0.8 / v });
      TAPS.forEach((u) => at(TLJ.pack[0] + (TLJ.pack[1] - TLJ.pack[0]) * u, "tap"));
      if (this.hasTops) at(TLJ.top[0] + 0.05, "sparkle");
    }
    at(this.T, "done");
    C.sort((a, b) => a[0] - b[0]);
    this.cues = C; this.cueI = 0;
  }
  skip() {
    if (this.done) return;
    this.t = this.T - 0.01;
    while (this.cueI < this.cues.length && this.cues[this.cueI][0] <= this.t) this.cueI++;
    this.cue("skip");
  }
  // ——— огонь, затяжки, пепел ———
  light() {
    if (this.lit) return;
    this.lit = true;
    this.lightT = 0;
    this.cue("light");
  }
  doPuff() {
    if (!this.lit) this.light();
    if (this.lightT != null && this.lightT < 0.84) this.lightT = 0.84; // торопим зажигалку
    if (this.bong) {
      if (this.bongT == null || this.bongT > 3.0) { this.bongT = 0; this.cue("bong", { dur: 1.6 }); }
      return;
    }
    if (this.puffT == null || this.puffT > 1.3) { this.puffT = 0; this.cue("puff", { dur: 1.1 }); }
  }
  canFlick() { return this.done && this.ignited && !this.bong && this.ashK > 0.24; }
  flickAsh() {
    if (!this.canFlick()) return false;
    const G = this.G, fs = this.finalScale;
    const L = G.len * (1 - this.burn * 0.72);
    const r = (G.r0 + (G.r1 - G.r0) * (L / G.len)) * fs;
    const p0 = this.toWorld(L);
    this.flakes.spawn(p0.x, p0.y, Math.round((this.calm ? 5 : 12) + this.ashK * 10), r * this.ashK, this.finalAngle);
    this.ashK = 0.1;
    this.flickT = 0;
    this.cue("ash");
    return true;
  }
  toWorld(lx) {
    const G = this.G, fs = this.finalScale, a = this.finalAngle;
    const d = (lx - G.len / 2) * fs;
    return { x: this.W / 2 + Math.cos(a) * d, y: this.cy0 + Math.sin(a) * d };
  }
  tipPos() {
    if (this.bong) { const L = this.bongL; return L ? { x: L.mouth.x, y: L.mouth.y - L.s * 0.35 } : { x: this.W / 2, y: this.H / 2 }; }
    const G = this.G;
    return this.toWorld(G.len * (1 - this.burn * 0.72) + G.r1 * 0.3);
  }
  hintPos() { return this.bong ? this.tipPos() : this.toWorld(this.G.len + this.G.r1 * 1.1); }
  emberK() {
    if (!this.lit) return 0;
    if (this.lightT != null && this.lightT < 0.85) return clamp((this.lightT - 0.55) / 0.3, 0, 1);
    return 1;
  }
  exhale(x, y, dir) {
    const n = this.calm ? 10 : 28;
    for (let i = 0; i < n; i++) this.smoke.emit(x + (Math.random() - 0.5) * 40, y + (Math.random() - 0.5) * 24, 1, 1.5, { vx: dir.vx * (0.7 + Math.random() * 0.6), vy: dir.vy * (0.7 + Math.random() * 0.6) });
    this.cue("exhale");
  }
  loop = (now) => {
    if (this.dead) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (!this.done) {
      this.t = Math.min(this.T, this.t + dt * this.speed);
      while (this.cueI < this.cues.length && this.cues[this.cueI][0] <= this.t) { const [, n, d] = this.cues[this.cueI++]; this.cue(n, d); }
      if (this.t >= this.T) { this.done = true; this.onDone(); }
    }
    this.time += dt;
    this.tick(dt);
    this.draw();
    this.raf = requestAnimationFrame(this.loop);
  };
  tick(dt) {
    // зажигалка: подъезжает, чиркает, пламя, кончик занимается
    if (this.lightT != null) {
      const p = this.lightT; this.lightT += dt;
      const cross = (x) => p < x && this.lightT >= x;
      if (cross(0.3)) this.cue("flint");
      if (cross(0.36)) this.cue("flame");
      if (cross(0.85)) {
        this.ignited = true;
        this.burn = Math.max(this.burn, 0.02);
        this.ashK = Math.max(this.ashK, 0.16);
        const tp = this.tipPos();
        this.sparks.spawn(tp.x, tp.y, this.calm ? 4 : 10);
        this.cue("catch");
      }
      if (this.lightT > 1.55) this.lightT = null;
    }
    const inhale = (this.puffT != null && this.puffT < 1.1) || (this.bongT != null && this.bongT < 1.6);
    this.puff = inhale ? Math.min(1, this.puff + dt * 3.5) : Math.max(0, this.puff - dt * 1.4);
    // затяжка джойнта
    if (this.puffT != null) {
      const p = this.puffT; this.puffT += dt;
      if (this.puffT < 1.1 && this.ignited) {
        this.burn = Math.min(1, this.burn + dt * 0.055);
        this.ashK = Math.min(1.9, this.ashK + dt * 0.22);
        if (Math.random() < dt * (this.calm ? 4 : 12)) { const tp = this.tipPos(); this.sparks.spawn(tp.x, tp.y, 1, 0.7); }
      }
      if (p < 1.5 && this.puffT >= 1.5) this.exhale(this.W * 0.16, this.H * 0.86, { vx: 70, vy: -60 });
      if (this.puffT > 2.2) this.puffT = null;
    }
    if (this.bongT != null) this.tickBong(dt);
    if (!inhale) this.agit = Math.max(0, this.agit - dt * 0.7);
    for (const b of this.bubbles) { b.y += b.vy * dt; b.x += Math.sin(this.time * 13 + b.ph) * 0.12 * dt; b.vy *= 1 + dt * 0.4; }
    this.bubbles = this.bubbles.filter((b) => b.y > -1.72);
    if (this.flickT != null) { this.flickT += dt; if (this.flickT > 0.45) this.flickT = null; }
    // тлеет само: нить дыма, редкие потрескивания
    if (this.ignited) {
      const tp = this.tipPos();
      if (!this.bong) {
        this.burn = Math.min(1, this.burn + dt * 0.003);
        this.ashK = Math.min(1.9, this.ashK + dt * 0.012);
        if (Math.random() < dt * (this.calm ? 2 : 6)) this.smoke.emit(tp.x, tp.y, 1, 0.55);
        if (Math.random() < dt * 0.35) this.cue("crackle");
      }
      if (this.puff < 0.5 && (this.bongT == null || this.bongT > 3.0) && (!this.calm || Math.random() < 0.5)) this.smoke.wisp(tp.x + (Math.random() - 0.5) * 0.6, tp.y);
    }
    this.smoke.step(dt);
    this.sparks.step(dt);
    this.flakes.step(dt, this.H - 16);
  }
  tickBong(dt) {
    const p = this.bongT; this.bongT += dt;
    const bt = this.bongT, L = this.bongL;
    const cross = (x) => p < x && bt >= x;
    if (bt < 1.6) {
      // пузыри из диффузора, камера наполняется молочным дымом
      const rate = this.calm ? 12 : 30;
      if (L && Math.random() < dt * rate) {
        const n = 1 + (Math.random() < 0.45 ? 1 : 0) + (Math.random() < 0.15 ? 1 : 0);
        for (let i = 0; i < n; i++) this.bubbles.push({ x: L.stemEnd.x + 0.14 + (Math.random() - 0.5) * 0.34, y: L.stemEnd.y + (Math.random() - 0.5) * 0.12, r: 0.04 + Math.random() * 0.1, vy: -(1.6 + Math.random() * 1.6), ph: Math.random() * 6 });
      }
      this.agit = Math.min(1, this.agit + dt * 3);
      this.chamber.dens = Math.min(0.92, this.chamber.dens + dt * 1.6);
      this.chamber.top = easeOut(bt / 1.6);
      this.chamber.bottom = 0;
      if (Math.random() < dt * (this.calm ? 3 : 8)) { const tp = this.tipPos(); this.sparks.spawn(tp.x, tp.y, 1, 0.6); }
    }
    if (cross(2.2)) this.cue("clear", { dur: 0.7 });
    if (bt >= 2.2) this.chamber.bottom = easeOut(seg(bt, 2.2, 2.9));
    if (cross(3.2) && L) this.exhale(L.lip.x + 30, L.lip.y - 26, { vx: 45, vy: -50 });
    if (bt > 3.4) { this.bongT = null; this.chamber = { top: 0, bottom: 0, dens: 0 }; }
  }
  setPhase(p) { if (p !== this.phase) { this.phase = p; this.onPhase(p); } }

  draw() {
    const g = this.g;
    g.clearRect(0, 0, this.W, this.H);
    this.drawTray(g);
    if (this.bong) this.drawBong(g, this.t);
    else this.drawJointScene(g, this.t);
    this.drawFx(g);
  }

  drawJointScene(g, t) {
    const sp = this.spec, G = this.G, P = this.paper, W = this.W, H = this.H, J = TLJ;
    const tPaper = easeOut(seg(t, ...J.paper));
    const tGrind = seg(t, ...J.grind);
    const tFilter = seg(t, ...J.filter);
    const tPour = seg(t, ...J.pour);
    const tAdd = seg(t, ...J.add);
    const tShape = ease(seg(t, ...J.shape));
    const tTuck = seg(t, ...J.tuck);
    const tRoll = seg(t, ...J.roll);
    const tLick = seg(t, ...J.lick);
    const tLift = ease(seg(t, ...J.lift));
    const tTwist = seg(t, ...J.twist);
    const tPack = seg(t, ...J.pack);
    const tTop = seg(t, ...J.top);
    if (t < 3.4) this.setPhase("grind");
    else if (t < 5.6) this.setPhase("fill");
    else if (t < 6.8) this.setPhase("addons");
    else if (t < J.lift[0]) this.setPhase("roll");
    else if (t >= this.T) this.setPhase("done");
    else if (t < J.pack[1] || !this.hasTops) this.setPhase("twist");
    else this.setPhase("toppings");

    this.finalAngle = -0.18 * tLift;
    this.finalScale = 1 + (this.liftK - 1) * tLift;

    if (t < J.lift[0]) {
      const px = P.x + (1 - tPaper) * W;
      const formed = tTuck >= 1;
      const r = G.r1;
      const y0 = this.bandY, y1 = P.y + r + this.gumH;
      let cy = y0;
      if (tRoll > 0) cy = lerp(y0, y1, ease(tRoll)) + Math.sin(tRoll * Math.PI * 6) * r * 0.12 * Math.sin(tRoll * Math.PI);
      if (tLick > 0.7) cy = lerp(y1, P.y + r, ease((tLick - 0.7) / 0.3));
      this.rollY = cy;
      const spin = (y0 - cy) / r + ease(tTuck) * 1.8 + Math.sin(t * 15) * 0.25 * (tRoll > 0 && tRoll < 1 ? 1 : 0);
      this.drawFlatPaper(g, px, P, tTuck, formed ? cy : null);
      if (G.fl > 0 && !formed) this.drawFilterBuild(g, tFilter, px);
      if (!formed) this.drawPile(g, tPour, tAdd, tShape);
      const F = this.fingers(t, { tShape, tTuck, tLick, cy });
      for (const f of F) if (!f.front) drawFinger(g, f);
      if (!formed) this.drawFlap(g, px, P, tTuck);
      if (tTuck > 0.82) {
        const a = formed ? 1 : (tTuck - 0.82) / 0.18;
        drawJoint(g, { ...sp, toppings: [] }, { x: P.x + G.len / 2, y: cy, k: this.k, alpha: a, appear: 0, time: 0, twist: 0 });
        drawSpin(g, P.x, cy, G, spin, mixTexture(sp), a);
      }
      if (tLick > 0 && tLick < 1) this.drawLick(g, P, cy, tLick);
      for (const f of F) if (f.front) drawFinger(g, f);
      if (t < 6.4) this.drawGrinder(g, tGrind, tPour, t);
      return;
    }
    // готовый джойнт: подъём → твист → трамбовка → топпинги
    const cx = W / 2;
    const cy = lerp(this.rollY ?? P.y + G.r1, this.cy0, tLift);
    const k = this.k * this.finalScale;
    const G2 = jointGeom(sp, k);
    let pulse = 0, taps = 0;
    for (const u of TAPS) { const d = (tPack - u) / 0.07; if (d > -1 && d < 1) pulse = Math.max(pulse, 1 - Math.abs(d)); if (tPack >= u) taps++; }
    const twist = ease(tTwist) * (1 - 0.12 * taps - 0.05 * pulse);
    let ang = this.finalAngle;
    if (this.flickT != null) ang += Math.sin(this.flickT * 46) * 0.05 * (1 - this.flickT / 0.45);
    g.save();
    if (pulse > 0) { g.translate(cx, cy); g.rotate(ang); g.scale(1 - 0.02 * pulse, 1 + 0.014 * pulse); g.rotate(-ang); g.translate(-cx, -cy); }
    drawJoint(g, sp, { x: cx, y: cy, k, angle: ang, appear: this.hasTops ? tTop : 1, time: this.time, burn: this.burn, puff: this.puff, twist, ash: this.ashK });
    if (twist > 0.05 && this.burn <= 0) this.drawTwistCreases(g, cx, cy, ang, G2, twist);
    g.restore();
    if (tTwist > 0 && tTwist < 1) this.drawTwistFingers(g, cx, cy, ang, G2, tTwist, twist);
    if (tPack > 0 && tPack < 1) this.drawPackPen(g, cx, cy, ang, G2, tPack, pulse, twist);
    if (tTop > 0 && tTop < 1 && this.hasTops) this.sparkle(g, cx, cy, G2.len, tTop);
  }

  // пальцы: большие снизу (под флапом), указательные сверху (поверх)
  fingers(t, s) {
    const G = this.G, P = this.paper, k = this.k, r = G.r1, J = TLJ;
    const pin = ease(seg(t, J.shape[0] - 0.1, J.shape[0] + 0.3));
    const pout = ease(seg(t, J.lick[1] - 0.25, J.lick[1] + 0.1));
    const pres = pin * (1 - pout);
    if (pres <= 0) return [];
    const wT = 16 * k, wI = 14 * k;
    const xs = [0.26, 0.74].map((u) => P.x + G.fl + (P.w - G.fl) * u);
    let yT, yI, jig = 0, press;
    if (t < J.tuck[0]) {
      yT = this.bandY + r * (2.9 - 1.5 * s.tShape);
      yI = this.bandY - r * (2.9 - 1.5 * s.tShape);
      jig = Math.sin(t * 17) * r * 0.32 * Math.sin(s.tShape * Math.PI);
      press = s.tShape;
    } else if (t < J.roll[0]) {
      yT = lerp(P.y + P.h, this.bandY + r * 0.9, ease(s.tTuck)) + r * 0.3;
      yI = this.bandY - r * 1.25;
      press = 0.6;
    } else {
      yT = s.cy + r * 1.02;
      yI = s.cy - r * (t < J.lick[0] ? 0.42 : 0.42 + 1.5 * ease(Math.min(1, s.tLick * 1.6)));
      jig = t < J.lick[0] ? Math.sin(t * 15) * r * 0.25 : 0;
      press = 0.85;
    }
    const offT = (1 - pres) * (this.H - yT + wT);
    const offI = (1 - pres) * (yI + wI * 5.5);
    return [
      { x: xs[0] + jig, y: yT + offT, ang: 0.12, w: wT, len: wT * 5.2, press, front: false },
      { x: xs[1] + jig, y: yT + offT, ang: -0.12, w: wT, len: wT * 5.2, press, front: false },
      { x: xs[0] + r * 0.7 - jig, y: yI - offI, ang: Math.PI - 0.09, w: wI, len: wI * 5.2, press, front: true },
      { x: xs[1] - r * 0.7 - jig, y: yI - offI, ang: Math.PI + 0.09, w: wI, len: wI * 5.2, press, front: true },
    ];
  }

  drawTray(g) {
    const W = this.W, H = this.H;
    const m = 10;
    // поднос начинается под полосой подписи (верхний край тонет в её градиенте)
    const y0 = this.top > 0 ? Math.max(m, this.top - 26) : m, Hs = this.Hs ?? H, ty = this.top || 0;
    const gr = g.createLinearGradient(0, y0, W, H);
    gr.addColorStop(0, "#17181c"); gr.addColorStop(0.5, "#1e1e22"); gr.addColorStop(1, "#101114"); // GTR graphite tray
    g.fillStyle = gr;
    trayPath(g, m, y0, W - m * 2, H - y0 - m, 22); g.fill();
    g.strokeStyle = "rgba(255,255,255,0.08)"; g.lineWidth = 2; g.stroke();
    // принт подноса: целиком в ширину подноса
    g.save();
    trayPath(g, m, y0, W - m * 2, H - y0 - m, 22); g.clip();
    g.fillStyle = "#ff3427"; // tray print in GTR red
    g.textAlign = "center";
    const maxW = (W - m * 2) * 0.86, bot = H - m - 14;
    // текст в свободной полосе [y0, y1]: две строки, если влезают, иначе одна; совсем тесно — без принта
    const print = (y0, y1, a) => {
      const room = y1 - y0;
      if (a <= 0.004 || room < 30) return;
      g.globalAlpha = a;
      const fit = (txt, fs) => { g.font = `900 ${fs}px Unbounded, sans-serif`; const w = g.measureText(txt).width; if (w > maxW) { fs = Math.floor(fs * maxW / w); g.font = `900 ${fs}px Unbounded, sans-serif`; } return fs; };
      let fs = Math.min(Hs * 0.16, room / 2.25);
      if (fs >= 34) {
        fs = Math.min(fit("STONE", fs), fit("SHOP", fs)); fit("STONE", fs);
        const yc = (y0 + y1) / 2;
        g.fillText("STONE", W / 2, yc - fs * 0.08);
        g.fillText("SHOP", W / 2, yc + fs * 1.02);
      } else {
        fs = fit("STONE SHOP", Math.min(Hs * 0.12, room * 0.78));
        g.fillText("STONE SHOP", W / 2, (y0 + y1) / 2 + fs * 0.36);
      }
    };
    if (this.bong || !this.paper) print(ty + Hs * 0.3, ty + Hs * 0.62, 0.07);
    else {
      // принт подноса — под бумагой, пока крутим; после подъёма — под готовым джойнтом (без «обрезков» за ним)
      const tl = ease(seg(this.t, ...TLJ.lift));
      const P = this.paper, G = this.G;
      if (tl < 1) print(P.y + P.h + Math.max(14, Hs * 0.03), bot, 0.07 * (1 - tl));
      if (tl > 0) {
        const fs = this.liftK || 1, half = (G.len * fs / 2) * Math.sin(0.18) + G.r1 * fs * 1.6;
        print(this.cy0 + half + 10, bot, 0.07 * tl);
      }
    }
    g.globalAlpha = 0.18;
    const mg = g.createRadialGradient(W * 0.82, H * 0.2, 0, W * 0.82, H * 0.2, H * 0.3);
    mg.addColorStop(0, "#fff7d6"); mg.addColorStop(1, "rgba(255,247,214,0)");
    g.fillStyle = mg; g.fillRect(0, 0, W, H);
    g.restore();
  }

  drawFlatPaper(g, px, P, tuck, cy) {
    const paper = paperOf(this.spec);
    const r = this.G.r1;
    const top = P.y;
    let bottom = P.y + P.h;
    if (tuck > 0) bottom = lerp(P.y + P.h, this.bandY + r * 0.9, ease(tuck));
    if (cy != null) bottom = cy - r * 0.6;
    const h = bottom - top;
    if (h <= 0.5) return;
    g.save();
    g.shadowColor = "rgba(0,0,0,0.4)"; g.shadowBlur = 12; g.shadowOffsetY = 4;
    g.globalAlpha = paper.glass ? 0.75 : 1;
    const pat = g.createPattern(paperTexture(paper), "repeat");
    if (pat.setTransform) pat.setTransform(new DOMMatrix().translate(px, top));
    g.fillStyle = pat;
    const trap = this.spec.method === "cone" || this.spec.method === "spliff" ? P.h * 0.08 * (1 - clamp(tuck * 3, 0, 1)) : 0;
    g.beginPath(); g.moveTo(px, top + trap); g.lineTo(px + P.w, top); g.lineTo(px + P.w, bottom); g.lineTo(px, bottom); g.closePath(); g.fill();
    g.restore();
    // клеевая полоска
    const gh = Math.max(2, P.h * 0.06);
    if (!paper.leaf && bottom > top + 3 + gh) {
      g.fillStyle = "rgba(255,255,255,0.22)";
      g.fillRect(px + 2, top + 3, P.w - 4, gh);
      g.fillStyle = "rgba(0,0,0,0.06)";
      g.fillRect(px + 2, top + 3 + gh, P.w - 4, 1);
    }
  }

  // нижний край бумаги загибается вверх и накрывает смесь
  drawFlap(g, px, P, tuck) {
    if (tuck <= 0) return;
    const G = this.G, r = G.r1, paper = paperOf(this.spec);
    const e = ease(tuck);
    const yb = lerp(P.y + P.h, this.bandY + r * 0.9, e);
    const ye = lerp(P.y + P.h, this.bandY - r * 0.85, Math.pow(e, 0.7));
    if (yb - ye < 1) return;
    const x0 = px, x1 = px + P.w;
    g.save();
    const sh = g.createLinearGradient(0, ye - r * 0.8, 0, ye);
    sh.addColorStop(0, "rgba(0,0,0,0)"); sh.addColorStop(1, "rgba(0,0,0,0.32)");
    g.fillStyle = sh; g.fillRect(x0, ye - r * 0.8, x1 - x0, r * 0.8);
    const alpha = paper.glass ? 0.82 : 1;
    g.globalAlpha = alpha;
    g.beginPath();
    g.moveTo(x0, yb);
    g.lineTo(x0, ye + 1);
    for (let x = x0; x <= x1; x += 10) g.lineTo(x, ye + Math.sin(x * 0.07 + 1) * 0.8);
    g.lineTo(x1, ye);
    g.lineTo(x1, yb);
    g.closePath();
    const pat = g.createPattern(paperTexture(paper), "repeat");
    if (pat.setTransform) pat.setTransform(new DOMMatrix().translate(px, 0));
    g.fillStyle = pat; g.fill();
    g.save();
    g.clip();
    if (paper.see > 0) {
      g.globalAlpha = paper.see * 0.6;
      g.fillStyle = g.createPattern(mixTexture(this.spec), "repeat");
      g.fillRect(px + G.fl, ye, P.w - G.fl, Math.max(0, this.bandY + r - ye));
      g.globalAlpha = alpha;
    }
    const gr = g.createLinearGradient(0, ye, 0, yb);
    // цилиндрическая светотень: кромка-губа, блик на изгибе, тень у сгиба
    gr.addColorStop(0, "rgba(0,0,0,0.22)");
    gr.addColorStop(0.07, "rgba(255,255,255,0.6)");
    gr.addColorStop(0.32, "rgba(255,255,255,0.16)");
    gr.addColorStop(0.58, "rgba(0,0,0,0.04)");
    gr.addColorStop(0.86, "rgba(0,0,0,0.24)");
    gr.addColorStop(1, "rgba(0,0,0,0.36)");
    g.fillStyle = gr; g.fillRect(x0, ye - 2, x1 - x0, yb - ye + 4);
    g.restore();
    g.strokeStyle = "rgba(255,255,255,0.8)"; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(x0, ye); g.lineTo(x1, ye); g.stroke();
    g.strokeStyle = "rgba(0,0,0,0.18)"; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x0, ye + 2.2); g.lineTo(x1, ye + 2.2); g.stroke();
    g.restore();
  }

  // горка неподвижна (всё насыпано, не формуем) — рисуем из кэша одним drawImage
  drawPile(g, tPour, tAdd, comp) {
    const still = tPour >= 1 && (tAdd >= 1 || !this.extras.length) && (comp === 0 || comp === 1);
    if (!still) return this.drawPileTo(g, tPour, tAdd, comp);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const key = `${comp}|${this.W}|${this.H}|${dpr}`;
    if (this.pileKey !== key) {
      const c = this.pileC || (this.pileC = document.createElement("canvas"));
      c.width = Math.round(this.W * dpr); c.height = Math.round(this.H * dpr);
      const x = c.getContext("2d");
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.drawPileTo(x, tPour, tAdd, comp);
      this.pileKey = key;
    }
    g.drawImage(this.pileC, 0, 0, this.W, this.H);
  }
  drawPileTo(g, tPour, tAdd, comp) {
    const P = this.paper, G = this.G, N = this.grains.length;
    const visible = Math.floor(N * easeOut(tPour));
    if (visible > 0) {
      const sh = clamp(tPour * 1.4, 0, 1);
      const half = G.r1 * 2.1 * (1 - 0.45 * comp);
      const x0 = P.x + G.fl, x1 = P.x + P.w;
      const gr = g.createLinearGradient(0, this.bandY - half * 0.6, 0, this.bandY + half * 1.6);
      gr.addColorStop(0, "rgba(40,20,10,0)"); gr.addColorStop(0.5, `rgba(40,20,10,${0.3 * sh})`); gr.addColorStop(1, "rgba(40,20,10,0)");
      g.fillStyle = gr; g.fillRect(x0, this.bandY - half * 0.6, x1 - x0, half * 2.2);
    }
    for (let i = 0; i < visible; i++) {
      const q = this.grains[i];
      const landT = clamp((tPour * (N + 60) - i) / 60, 0, 1);
      let x = q.x, y = q.y;
      if (landT < 1) {
        const sxp = P.x + G.fl + (i / N) * (P.w - G.fl);
        x = lerp(sxp + (q.x - sxp) * 0.2, q.x, landT);
        y = lerp(this.grinder.y + this.grinder.r * 0.9, q.y, landT * landT);
      }
      if (comp > 0) y = lerp(y, this.bandY + (y - this.bandY) * 0.55, comp);
      g.fillStyle = q.c;
      if (q.tob) { g.fillRect(x, y, q.s * 3, q.s * 0.6); continue; }
      const pl = q.poly;
      g.beginPath(); g.moveTo(x + pl[0], y + pl[1]);
      for (let v = 2; v < pl.length; v += 2) g.lineTo(x + pl[v], y + pl[v + 1]);
      g.closePath(); g.fill();
      if (q.hl) { g.fillStyle = q.hl; g.fillRect(x - q.s * 0.45, y - q.s * 0.4, q.s * 0.6, q.s * 0.3); }
      if (q.thread) { g.strokeStyle = q.thread; g.lineWidth = Math.max(0.5, q.s * 0.3); g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + q.s * 1.6, y - q.s * (q.a - 1.5), x + q.s * 2.8 * Math.cos(q.a), y + q.s * 1.2 * Math.sin(q.a)); g.stroke(); }
      if (q.frost) { g.fillStyle = "rgba(240,242,230,0.6)"; g.fillRect(x + q.s * 0.15, y - q.s * 0.3, 1, 1); }
    }
    for (const e of this.extras) {
      if (e.rail) {
        const prog = clamp(tAdd * 1.4, 0, 1);
        if (prog <= 0) continue;
        g.strokeStyle = e.rail; g.lineWidth = Math.max(2, G.r0 * 0.35); g.lineCap = "round";
        g.beginPath();
        const x0 = P.x + G.fl + 4, x1 = x0 + (P.w - G.fl - 10) * prog;
        for (let x = x0; x <= x1; x += 3) { const y = this.bandY + Math.sin(x * 0.12) * 1.5 * (1 - comp * 0.5); x === x0 ? g.moveTo(x, y) : g.lineTo(x, y); }
        g.stroke();
        g.strokeStyle = "rgba(255,255,255,0.5)"; g.lineWidth = 1; g.stroke();
        continue;
      }
      if (e.o * 0.8 > tAdd) continue; // все успевают упасть к концу фазы
      const fall = clamp((tAdd - e.o * 0.8) * 6, 0, 1);
      const y = lerp(e.y - 80, e.y, fall * fall);
      g.fillStyle = e.c;
      g.beginPath(); g.ellipse(e.x, comp > 0 ? lerp(y, this.bandY + (y - this.bandY) * 0.55, comp) : y, e.s, e.s * 0.7, e.o * 6, 0, Math.PI * 2); g.fill();
    }
  }

  drawLick(g, P, cy, tl) {
    const gy = P.y + 3, gh = Math.max(3, P.h * 0.07);
    if (cy - this.G.r1 * 0.6 < gy + gh * 0.6) return;
    const sweep = ease(clamp(tl / 0.62, 0, 1));
    const x0 = P.x + 2, x1 = x0 + (P.w - 4) * sweep;
    g.save();
    const wg = g.createLinearGradient(0, gy, 0, gy + gh);
    // мокрая бумага темнеет и просвечивает, сверху — влажный блик
    wg.addColorStop(0, "rgba(70,95,120,0.34)"); wg.addColorStop(0.5, "rgba(90,120,150,0.22)"); wg.addColorStop(1, "rgba(60,85,110,0.32)");
    g.fillStyle = wg; g.fillRect(x0, gy, x1 - x0, gh);
    g.fillStyle = "rgba(255,255,255,0.85)"; g.fillRect(x0, gy + gh * 0.18, x1 - x0, Math.max(1, gh * 0.14));
    const R = rng(77);
    for (let i = 0; i < 18; i++) {
      const x = x0 + R() * (P.w - 4), y = gy + R() * gh, s = 1 + R() * 1.8;
      if (x > x1) continue;
      g.fillStyle = "rgba(50,80,110,0.35)";
      g.beginPath(); g.ellipse(x, y, s, s * 0.65, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = "rgba(255,255,255,0.95)";
      g.beginPath(); g.ellipse(x - s * 0.3, y - s * 0.25, s * 0.38, s * 0.26, 0, 0, Math.PI * 2); g.fill();
    }
    if (sweep < 1) {
      const fg = g.createRadialGradient(x1, gy + gh / 2, 0, x1, gy + gh / 2, gh * 3);
      fg.addColorStop(0, "rgba(255,255,255,0.9)"); fg.addColorStop(0.3, "rgba(255,190,215,0.35)"); fg.addColorStop(1, "rgba(255,190,215,0)");
      g.fillStyle = fg; g.fillRect(x1 - gh * 3, gy - gh * 2.5, gh * 6, gh * 6);
    }
    g.restore();
  }

  drawFilterBuild(g, tF, px) {
    if (tF <= 0) return;
    const G = this.G, P = this.paper, f = this.spec.filter;
    const x = px + G.fl / 2, y = this.bandY, r = G.r0;
    g.save();
    if (f === "glass" || f === "wood" || f === "carbon") {
      // готовый типс падает и пружинит
      const land = easeOut(clamp(tF / 0.62, 0, 1));
      const bounce = tF > 0.62 ? Math.sin(seg(tF, 0.62, 0.8) * Math.PI) * r * 0.5 : 0;
      g.translate(x, lerp(y - P.h * 1.2, y, land) - bounce);
      g.globalAlpha = clamp(tF * 4, 0, 1);
      const ext = f === "glass" ? r * 2.2 : 0;
      const x0 = -G.fl / 2 - ext, w = G.fl + ext;
      const cyl = g.createLinearGradient(0, -r, 0, r);
      const stops = f === "glass" ? [[0, "rgba(180,230,255,0.55)"], [0.2, "rgba(255,255,255,0.85)"], [0.35, "rgba(200,240,255,0.18)"], [0.85, "rgba(160,220,255,0.25)"], [1, "rgba(120,200,255,0.6)"]]
        : f === "wood" ? [[0, "#5e3a1c"], [0.25, "#d9a76e"], [0.5, "#a87444"], [1, "#4a2a12"]] : [[0, "#8f8f8f"], [0.25, "#ffffff"], [0.55, "#dcdcdc"], [1, "#707070"]];
      stops.forEach(([p, c]) => cyl.addColorStop(p, c));
      g.fillStyle = cyl;
      g.beginPath(); g.roundRect(x0, -r, w, r * 2, r * 0.4); g.fill();
      if (f === "wood") { g.strokeStyle = "rgba(70,38,14,0.35)"; g.lineWidth = 0.7; for (let i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(x0 + 2, i * r * 0.32); g.bezierCurveTo(x0 + w * 0.3, i * r * 0.32 + 2, x0 + w * 0.7, i * r * 0.32 - 2, x0 + w - 2, i * r * 0.32); g.stroke(); } }
      if (f === "carbon") { g.fillStyle = "#1a1a1a"; g.fillRect(x0, -r, w * 0.1, r * 2); g.fillRect(x0 + w * 0.9, -r, w * 0.1, r * 2); }
      g.strokeStyle = "rgba(255,255,255,0.5)"; g.lineWidth = 1;
      g.beginPath(); g.roundRect(x0, -r, w, r * 2, r * 0.4); g.stroke();
      g.restore();
      return;
    }
    // картонка: падает плоской, складывается «W» и скручивается в спираль
    const drop = easeOut(clamp(tF / 0.3, 0, 1));
    const fold = f === "crutch" ? ease(seg(tF, 0.3, 0.62)) : 0;
    const roll = ease(seg(tF, f === "crutch" ? 0.62 : 0.35, 0.92));
    const h = lerp(r * 2.7, r * 2, roll);
    const curW = lerp(lerp(G.fl * 3.4, G.fl * 2.1, fold), G.fl, roll);
    g.translate(x, lerp(y - P.h * 1.1, y, drop));
    g.globalAlpha = clamp(tF * 5, 0, 1);
    const rr = Math.min(h / 2, r * 0.25 + roll * r * 0.75);
    const card = () => { g.beginPath(); g.roundRect(-curW / 2, -h / 2, curW, h, rr); };
    g.save();
    g.shadowColor = "rgba(0,0,0,0.35)"; g.shadowBlur = 6; g.shadowOffsetY = 2;
    card(); g.fillStyle = "#dfcda6"; g.fill(); // матовый крафт-картон
    g.restore();
    g.save();
    card(); g.clip();
    if (roll < 0.6) {
      g.globalAlpha *= 1 - roll / 0.6;
      g.fillStyle = "rgba(122,157,30,0.75)";
      g.font = `800 ${Math.max(5, h * 0.3)}px Unbounded, sans-serif`;
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(curW > G.fl * 2.8 ? "STONE SHOP" : "GTR", 0, 1);
      g.globalAlpha = clamp(tF * 5, 0, 1);
    }
    if (fold > 0 && roll < 1) {
      const n = 6;
      for (let i = 0; i < n; i++) {
        g.fillStyle = i % 2 ? `rgba(90,70,40,${0.2 * fold * (1 - roll * 0.7)})` : `rgba(255,248,228,${0.16 * fold * (1 - roll * 0.7)})`;
        g.fillRect(-curW / 2 + (curW * i) / n, -h / 2, curW / n + 0.5, h);
      }
    }
    if (roll > 0) {
      const sg = g.createLinearGradient(0, -h / 2, 0, h / 2);
      // картон матовый: мягкая светотень без металлического блика
      sg.addColorStop(0, `rgba(40,25,5,${0.2 * roll})`); sg.addColorStop(0.32, `rgba(255,246,220,${0.12 * roll})`); sg.addColorStop(1, `rgba(40,25,5,${0.3 * roll})`);
      g.fillStyle = sg; g.fillRect(-curW / 2, -h / 2, curW, h);
    }
    g.restore();
    g.strokeStyle = "#9c8660"; g.lineWidth = 1; card(); g.stroke();
    if (roll > 0.15) {
      // торец со спиралью
      const rx = Math.max(1.5, (h / 2) * 0.34), ry = h / 2;
      g.save();
      g.translate(-curW / 2, 0);
      g.globalAlpha *= clamp((roll - 0.15) / 0.4, 0, 1);
      g.fillStyle = "#dcc9a0"; g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "#8a7550"; g.lineWidth = Math.max(0.6, ry * 0.09);
      g.beginPath();
      if (f === "crutch") { g.moveTo(-rx * 0.1, -ry * 0.75); for (let i = 0; i <= 6; i++) g.lineTo(i % 2 ? rx * 0.5 : -rx * 0.5, -ry * 0.75 + (i * ry * 1.5) / 6); }
      else for (let a = 0; a < 14 * roll; a += 0.2) { const k = (a / 14) * 0.9; a ? g.lineTo(Math.cos(a) * rx * k, Math.sin(a) * ry * k) : g.moveTo(0, 0); }
      g.stroke();
      g.restore();
    }
    g.restore();
  }

  drawGrinder(g, tG, tPour, t) {
    const gr = this.grinder;
    let x = gr.x, y = gr.y;
    const P = this.paper, G = this.G;
    let tilt = 0;
    if (tPour > 0) {
      x = lerp(gr.x, P.x + G.fl + (P.w - G.fl) * tPour, Math.min(1, tPour * 4));
      tilt = Math.sin(t * 18) * 0.06;
    }
    // во время помола корпус чуть дрожит
    const grinding = tG > 0.25 && tG < 0.95;
    if (grinding) { x += Math.sin(t * 53) * 0.8; y += Math.cos(t * 47) * 0.6; }
    const fade = t > 6.2 ? 1 - (t - 6.2) / 0.2 : clamp((t - 0.3) * 3, 0, 1);
    g.save();
    g.globalAlpha = clamp(fade, 0, 1);
    g.translate(x, y);
    g.rotate(tilt);
    const r = gr.r;
    g.fillStyle = "rgba(0,0,0,0.35)";
    g.beginPath(); g.ellipse(6, 10, r * 1.05, r * 1.05, 0, 0, Math.PI * 2); g.fill();
    const body = g.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r * 1.1);
    body.addColorStop(0, "#9a9aa6"); body.addColorStop(0.6, "#4a4a55"); body.addColorStop(1, "#24242c");
    g.fillStyle = body;
    g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
    // насечка крутится туда-обратно, как настоящим запястьем
    const spin = grinding ? (tG - 0.25) * 30 + Math.sin((tG - 0.25) * 40) * 0.35 : tG >= 0.95 ? 0.7 * 30 : 0;
    g.strokeStyle = "rgba(255,255,255,0.25)";
    g.lineWidth = 1.2;
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2 + spin;
      g.beginPath(); g.moveTo(Math.cos(a) * r * 0.86, Math.sin(a) * r * 0.86); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); g.stroke();
    }
    const open = tG < 0.25 ? 1 : 0;
    if (open || tPour > 0) {
      g.fillStyle = "#1c1c22";
      g.beginPath(); g.arc(0, 0, r * 0.82, 0, Math.PI * 2); g.fill();
      if (tPour > 0) {
        g.fillStyle = g.createPattern(mixTexture(this.spec), "repeat");
        g.beginPath(); g.arc(0, 0, r * 0.8 * (1 - tPour * 0.7), 0, Math.PI * 2); g.fill();
      } else {
        g.fillStyle = "#8a8a96";
        for (let i = 0; i < 18; i++) {
          const a = (i / 18) * Math.PI * 2, rr = r * (i % 2 ? 0.35 : 0.6);
          g.beginPath(); g.moveTo(Math.cos(a) * rr - 2, Math.sin(a) * rr); g.lineTo(Math.cos(a) * rr + 2, Math.sin(a) * rr); g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr - 6); g.fill();
        }
      }
    } else {
      const lid = g.createRadialGradient(-r * 0.25, -r * 0.3, 0, 0, 0, r * 0.85);
      lid.addColorStop(0, "#c8c8d2"); lid.addColorStop(1, "#5a5a66");
      g.fillStyle = lid;
      g.beginPath(); g.arc(0, 0, r * 0.84, 0, Math.PI * 2); g.fill();
      g.save(); g.rotate(spin);
      g.fillStyle = "#1a1a1f";
      g.font = `800 ${Math.round(r * 0.26)}px Unbounded, sans-serif`;
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText("GTR", 0, 0);
      g.restore();
    }
    g.restore();
    if (tG < 0.3) {
      for (const c of this.chips) {
        const tt = clamp((t - 0.6 - c.delay) / 0.5, 0, 1);
        if (tt <= 0 || tt >= 1) continue;
        const s = gr.r * 0.9 * c.s * (1 - tt * 0.5);
        g.save();
        g.globalAlpha = 1 - tt * 0.3;
        g.translate(gr.x + c.dx * (1 - tt), lerp(-40, gr.y, tt * tt));
        g.rotate(c.rot + tt * 2);
        g.drawImage(c.img, -s / 2, -s / 2, s, s);
        g.restore();
      }
    }
    if (tPour > 0 && tPour < 1) {
      const R = rng(Math.floor(t * 30));
      for (let i = 0; i < 26; i++) {
        const yy = y + gr.r * 0.9 + R() * (this.bandY - y - gr.r * 0.9);
        g.fillStyle = this.grains[Math.floor(R() * this.grains.length)].c;
        g.fillRect(x + (R() - 0.5) * 14, yy, 2, 2);
      }
    }
  }

  // складки закрученного кончика
  drawTwistCreases(g, cx, cy, ang, G2, twist) {
    const tl = G2.r1 * 1.6 * twist;
    const r1 = G2.r1;
    g.save();
    g.translate(cx, cy); g.rotate(ang); g.translate(-G2.len / 2, 0);
    g.strokeStyle = "rgba(0,0,0,0.2)"; g.lineWidth = Math.max(0.6, G2.k * 0.25);
    for (let i = 0; i < 4; i++) {
      const x = G2.len + tl * (0.1 + i * 0.2);
      const hh = r1 * Math.max(0.15, 1 - (x - G2.len) / tl) * 0.9;
      g.beginPath(); g.moveTo(x - tl * 0.08, -hh); g.quadraticCurveTo(x + tl * 0.05, 0, x + tl * 0.12, hh); g.stroke();
    }
    g.restore();
  }
  drawTwistFingers(g, cx, cy, ang, G2, tt, twist) {
    const pres = ease(seg(tt, 0, 0.2)) * (1 - ease(seg(tt, 0.8, 1)));
    if (pres <= 0) return;
    const kk = this.k * this.finalScale, w = 11.5 * kk, r = G2.r1;
    const lx = G2.len + r * 1.6 * twist * 0.4;
    const roll = Math.sin(tt * Math.PI * 7) * r * 0.45;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const at = (ax, ny) => ({ x: cx + ca * (ax - G2.len / 2) - sa * ny, y: cy + sa * (ax - G2.len / 2) + ca * ny });
    const off = (1 - pres) * this.H * 0.5;
    const th = at(lx + roll, r * 0.5 + off), ix = at(lx - roll, -r * 0.5 - off);
    drawFinger(g, { x: th.x, y: th.y, ang, w, len: w * 5, press: 0.7 });
    drawFinger(g, { x: ix.x, y: ix.y, ang: ang + Math.PI, w: w * 0.9, len: w * 5, press: 0.7 });
  }
  drawPackPen(g, cx, cy, ang, G2, tp, pulse, twist) {
    const kk = this.k * this.finalScale;
    const inn = ease(seg(tp, 0, 0.2)), out = ease(seg(tp, 0.84, 1));
    const tipX = G2.len + G2.r1 * 1.6 * twist;
    const gap = G2.r1 * 1.2 * (1 - pulse) + (1 - inn) * this.W * 0.9 + out * this.W * 0.9;
    // ручка заходит сверху-слева почти вертикально и постукивает по кончику
    const d = tipX - G2.len / 2, pa = Math.PI / 2 - 0.42;
    const tx = cx + Math.cos(ang) * d, ty = cy + Math.sin(ang) * d;
    drawPen(g, { x: tx - Math.cos(pa) * gap, y: ty - Math.sin(pa) * gap, ang: pa, w: 8.5 * kk, len: 150 * kk });
  }

  drawBong(g, t) {
    const W = this.W, H = this.H;
    const tGrind = seg(t, 0.4, 3.2);
    const tIn = easeOut(seg(t, 0.05, 0.9));
    const tPour = seg(t, 3.6, 6.2);
    const tAdd = seg(t, 5.8, 7.4);
    if (t < 3.6) this.setPhase("grind");
    else if (t < 5.8) this.setPhase("fill");
    else if (t < this.T) this.setPhase("addons");
    else this.setPhase("done");
    this.finalAngle = 0; this.finalScale = 1;
    const h = Math.min(this.Hs * 0.8, W * 1.45);
    const baseY = H * 0.94;
    const L = bongLayout(W / 2, baseY, h);
    this.bongL = L;
    const gr = this.grinder;
    gr.x = clamp(L.mouth.x, gr.r + 22, W - gr.r - 22);
    gr.y = Math.max(this.top + gr.r + 12, L.mouth.y - H * 0.3);
    const mix = mixTexture(this.spec);
    g.save();
    g.globalAlpha = tIn;
    g.translate(0, (1 - tIn) * 40);
    drawBeakerBong(g, { x: W / 2, y: baseY, h, mix, fill: easeOut(tPour), burn: this.emberK(), puff: this.puff, time: this.time, smoke: this.chamber, bubbles: this.bubbles, agit: this.agit });
    g.restore();
    // крошки допадают в чашу
    if (tPour > 0 && tPour < 1) {
      const R = rng(Math.floor(t * 30));
      const y0 = gr.y + gr.r * 0.9, y1 = L.mouth.y - L.s * 0.2;
      for (let i = 0; i < 30; i++) {
        g.fillStyle = this.grains[Math.floor(R() * this.grains.length)].c;
        g.fillRect(gr.x + (R() - 0.5) * 16 + (L.mouth.x - gr.x) * R(), y0 + R() * (y1 - y0), 2, 2);
      }
    }
    for (const e of this.extras) {
      if (e.rail || e.o * 0.8 > tAdd) continue;
      const fall = clamp((tAdd - e.o * 0.8) * 5, 0, 1);
      const a = e.o * 40, d = (e.o * 7) % 1;
      const ex = L.mouth.x + Math.cos(a) * d * L.s * 0.4, ey = L.mouth.y - L.s * 0.25 + Math.sin(a) * d * L.s * 0.1;
      g.fillStyle = e.c;
      g.beginPath(); g.ellipse(ex, lerp(ey - 90, ey, fall * fall), e.s, e.s * 0.7, 0, 0, Math.PI * 2); g.fill();
    }
    if (t < 6.4) this.drawGrinderBong(g, tGrind, tPour, t);
  }
  drawGrinderBong(g, tG, tPour, t) {
    const save = this.paper, sb = this.bandY, G = this.G;
    this.paper = { x: this.grinder.x - 1, w: 2, y: 0, h: 0 };
    this.bandY = this.bongL ? this.bongL.mouth.y - this.bongL.s * 0.2 : this.H * 0.6;
    this.G = { ...G, fl: 0 };
    this.drawGrinder(g, tG, tPour, t);
    this.paper = save; this.G = G; this.bandY = sb;
  }

  // слой эффектов: свет уголька, пепел, дым, искры, зажигалка, подсказка
  drawFx(g) {
    this.flakes.draw(g);
    const ek = this.emberK();
    let light = null;
    if (ek > 0) {
      const tp = this.tipPos();
      const k = (0.05 + this.puff * 0.12) * ek;
      g.save();
      g.globalCompositeOperation = "lighter";
      const R = 110 + this.puff * 40;
      const rg = g.createRadialGradient(tp.x, tp.y, 0, tp.x, tp.y, R);
      rg.addColorStop(0, `rgba(255,120,40,${k})`); rg.addColorStop(1, "rgba(255,80,20,0)");
      g.fillStyle = rg; g.fillRect(tp.x - R, tp.y - R, R * 2, R * 2);
      g.restore();
      light = { x: tp.x, y: tp.y, k: (0.55 + this.puff * 0.45) * ek, r: 1 + this.puff * 0.4 };
    }
    this.smoke.draw(g, light);
    this.sparks.draw(g);
    if (this.lightT != null) this.drawLighterFx(g);
    if (this.done && !this.lit) this.drawHint(g);
  }
  drawLighterFx(g) {
    const lt = this.lightT;
    const inn = easeOut(clamp(lt / 0.3, 0, 1)), out = ease(seg(lt, 1.15, 1.55));
    const flame = lt < 0.36 ? 0 : lt < 1.15 ? Math.min(1, (lt - 0.36) * 8) : 1 - out;
    let s, tx, ty, ang;
    if (this.bong) {
      const L = this.bongL;
      if (!L) return;
      s = L.s * 0.55; ang = 0.75;
      tx = L.mouth.x - s * 1.25; ty = L.mouth.y + s * 0.55;
    } else {
      const tip = this.toWorld(this.G.len + this.G.r1 * 0.2);
      s = this.G.r1 * this.finalScale * 1.5; ang = -0.1;
      tx = tip.x + s * 0.05; ty = tip.y + s * 1.55 * 0.72;
    }
    const sx = tx + this.W * 0.25, sy = this.H + s * 3;
    const k = inn * (1 - out);
    drawLighter(g, { x: lerp(sx, tx, k), y: lerp(sy, ty, k), s, ang, flame, t: this.time });
  }

  sparkle(g, cx, cy, len, tt) {
    const R = rng(Math.floor(this.time * 20));
    g.save();
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < (this.calm ? 6 : 14); i++) {
      const x = cx + (R() - 0.5) * len, y = cy + (R() - 0.5) * 30;
      const s = 2 + R() * 5;
      g.fillStyle = `rgba(255,${200 + R() * 55},${150 + R() * 100},${0.8 * Math.sin(tt * Math.PI)})`;
      g.beginPath(); g.moveTo(x - s, y); g.lineTo(x, y - s * 0.25); g.lineTo(x + s, y); g.lineTo(x, y + s * 0.25); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s * 0.25, y); g.lineTo(x, y + s); g.lineTo(x - s * 0.25, y); g.closePath(); g.fill();
    }
    g.restore();
  }

  drawHint(g) {
    const p = this.hintPos();
    // толстый бланк на узком экране: кольцо не уезжает за край холста
    p.x = clamp(p.x, 22, this.W - 22); p.y = clamp(p.y, 22, this.H - 22);
    const a = 0.4 + 0.4 * Math.sin(this.time * 4);
    g.strokeStyle = `rgba(255,52,39,${a})`; // UI hint ring: GTR neon red
    g.lineWidth = 2;
    g.beginPath(); g.arc(p.x, p.y, 14 + 4 * Math.sin(this.time * 4), 0, Math.PI * 2); g.stroke();
  }
}

function lerp(a, b, t) { return a + (b - a) * t; }

// Статичный превью джойнта для конструктора
export function drawPreview(canvas, spec) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const r = canvas.getBoundingClientRect();
  canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
  const g = canvas.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, r.width, r.height);
  if (spec.method === "bong") {
    // полноценный бонг-колба: стекло, вода, шахта, чаша, лёд
    const h = Math.min(r.height * 0.88, r.width * 1.5);
    const has = spec.strains.length > 0;
    drawBeakerBong(g, { x: r.width / 2, y: r.height / 2 + h * 0.49, h, mix: has ? mixTexture(spec) : null, fill: has ? 1 : 0, time: performance.now() / 1000 });
    return;
  }
  const sz = sizeOf(spec);
  const k = Math.min((r.width * 0.8) / (sz.len * 1.15), (r.height * 0.32) / (sz.r * 2));
  drawJoint(g, spec, { x: r.width / 2 + 6, y: r.height / 2, k, angle: -0.1, appear: 1, time: performance.now() / 1000 });
}

// поднос GTR: срез 45° справа сверху и слева снизу, как у кнопок
function trayPath(g, x, y, w, h, c) {
  g.beginPath();
  g.moveTo(x, y); g.lineTo(x + w - c, y); g.lineTo(x + w, y + c);
  g.lineTo(x + w, y + h); g.lineTo(x + c, y + h); g.lineTo(x, y + h - c);
  g.closePath();
}
