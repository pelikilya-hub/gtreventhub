// Джойнт: текстуры, рендер готового изделия и анимация скрутки.
import { rng, hexToRgb, budThumb } from "./bud.js";
import { STRAINS, ADDONS, SIZES, PAPERS, WRAPS } from "./data.js";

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
    // жилки табачного листа
    for (let i = 0; i < 26; i++) {
      g.strokeStyle = shade(fb, 0.8 + R() * 0.5, 0.35 + R() * 0.3);
      g.lineWidth = 0.6 + R() * 1.8;
      g.beginPath();
      const y = R() * 128;
      g.moveTo(-10, y);
      g.bezierCurveTo(80, y + (R() - 0.5) * 30, 170, y + (R() - 0.5) * 30, 266, y + (R() - 0.5) * 20);
      g.stroke();
    }
    for (let i = 0; i < 900; i++) {
      g.fillStyle = shade(fb, 0.7 + R() * 0.9, 0.18);
      g.fillRect(R() * 256, R() * 128, 1 + R() * 3, 1 + R() * 2);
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

// Рисует готовый джойнт. o: {x, y, k, angle, burn (0..1), alpha, appear (0..1 для топпингов), time}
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

  // тень на столе
  g.save();
  g.fillStyle = "rgba(0,0,0,0.35)";
  g.filter = `blur(${Math.max(2, G.r1 * 0.6)}px)`;
  g.beginPath();
  g.ellipse(L / 2, G.r1 * 1.25, L * 0.52, G.r1 * 0.5, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();

  // стеклянный типс торчит наружу
  if (spec.filter === "glass") drawGlassTip(g, G, -G.r0 * 2.2);

  bodyPath(g, G, spec.method === "blunt" ? 0.35 : 1, visLen);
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
  // фильтр под бумагой чуть темнее/светлее
  if (G.fl > 0) {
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
    sg.addColorStop(0.2, "rgba(255,255,255,0.65)");
    sg.addColorStop(0.3, "rgba(255,255,255,0.05)");
    sg.addColorStop(0.8, "rgba(255,255,255,0.12)");
    sg.addColorStop(1, "rgba(0,0,0,0.45)");
  } else {
    sg.addColorStop(0, "rgba(0,0,0,0.42)");
    sg.addColorStop(0.24, "rgba(255,255,255,0.32)");
    sg.addColorStop(0.45, "rgba(255,255,255,0)");
    sg.addColorStop(0.8, "rgba(0,0,0,0.14)");
    sg.addColorStop(1, "rgba(0,0,0,0.5)");
  }
  g.fillStyle = sg;
  g.fillRect(-10, -G.r1 * 1.4, L + G.r1 * 3, G.r1 * 2.8);
  g.restore();

  // торец фильтра
  drawFilterEnd(g, spec, G, mix);

  // прогоревший конец
  if (burn > 0) drawEmber(g, G, L, t, o.puff || 0, mix);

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
    g.fillStyle = "#e9dcc0";
    g.fillRect(-rx, -r, rx * 2, r * 2);
    g.strokeStyle = "#9c8a66";
    g.lineWidth = Math.max(0.6, r * 0.09);
    g.beginPath();
    if (f === "crutch") {
      g.moveTo(-rx * 0.1, -r * 0.8);
      for (let i = 0; i <= 6; i++) g.lineTo((i % 2 ? rx * 0.55 : -rx * 0.55), -r * 0.8 + (i * r * 1.6) / 6);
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
    g.fillStyle = "#b07c46"; g.fillRect(-rx, -r, rx * 2, r * 2);
    g.strokeStyle = "rgba(90,50,20,0.6)"; g.lineWidth = 0.7;
    for (let i = 1; i < 5; i++) { g.beginPath(); g.ellipse(0, 0, rx * i / 5, r * i / 5, 0, 0, Math.PI * 2); g.stroke(); }
    g.fillStyle = "#3a2210"; g.beginPath(); g.ellipse(0, 0, rx * 0.28, r * 0.28, 0, 0, Math.PI * 2); g.fill();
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

function drawEmber(g, G, L, t, puff, mix) {
  const r = G.r0 + (G.r1 - G.r0) * (L / G.len);
  const ash = r * 1.1;
  // пепел
  const ag = g.createLinearGradient(L, -r, L, r);
  ag.addColorStop(0, "#6b6b6b"); ag.addColorStop(0.3, "#d7d7d2"); ag.addColorStop(1, "#4a4a4a");
  g.fillStyle = ag;
  g.beginPath();
  g.moveTo(L - 1, -r); g.quadraticCurveTo(L + ash, -r * 0.9, L + ash * 1.15, 0); g.quadraticCurveTo(L + ash, r * 0.9, L - 1, r); g.closePath();
  g.fill();
  g.strokeStyle = "rgba(40,40,40,0.4)"; g.lineWidth = 0.6;
  for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(L + ash * 0.25 * i, -r * (1 - i * 0.18)); g.lineTo(L + ash * 0.25 * i, r * (1 - i * 0.18)); g.stroke(); }
  // уголёк
  const flick = 0.75 + 0.25 * Math.sin(t * 13) * Math.sin(t * 7.3) + puff * 0.6;
  g.save();
  g.globalCompositeOperation = "lighter";
  const eg = g.createRadialGradient(L + ash * 0.3, 0, 0, L + ash * 0.3, 0, r * 2.8 * (0.8 + puff * 0.5));
  eg.addColorStop(0, `rgba(255,220,120,${0.9 * flick})`);
  eg.addColorStop(0.25, `rgba(255,90,20,${0.7 * flick})`);
  eg.addColorStop(1, "rgba(255,40,0,0)");
  g.fillStyle = eg;
  g.beginPath(); g.arc(L + ash * 0.3, 0, r * 2.8, 0, Math.PI * 2); g.fill();
  g.restore();
  g.fillStyle = `rgba(255,${120 + 80 * flick},40,${0.85})`;
  g.beginPath(); g.ellipse(L + 1, 0, ash * 0.25, r * 0.92, 0, 0, Math.PI * 2); g.fill();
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
export class Smoke {
  constructor() { this.p = []; }
  emit(x, y, n, power = 1) {
    for (let i = 0; i < n; i++) {
      this.p.push({ x: x + (Math.random() - 0.5) * 4, y, vx: (Math.random() - 0.3) * 12 * power, vy: -(18 + Math.random() * 26) * power, r: 3 + Math.random() * 5, a: 0.22 + Math.random() * 0.15, life: 0, max: 3 + Math.random() * 3, ph: Math.random() * 6 });
    }
  }
  step(dt) {
    for (const s of this.p) {
      s.life += dt;
      s.x += (s.vx + Math.sin(s.life * 2.2 + s.ph) * 10) * dt;
      s.y += s.vy * dt;
      s.vy *= 0.995;
      s.r += dt * (8 + s.r * 0.5);
    }
    this.p = this.p.filter((s) => s.life < s.max);
  }
  draw(g) {
    for (const s of this.p) {
      const a = s.a * (1 - s.life / s.max);
      const gr = g.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r);
      gr.addColorStop(0, `rgba(225,228,235,${a})`);
      gr.addColorStop(1, "rgba(225,228,235,0)");
      g.fillStyle = gr;
      g.beginPath(); g.arc(s.x, s.y, s.r, 0, Math.PI * 2); g.fill();
    }
  }
}

// ——— анимация скрутки ———
export class RollScene {
  constructor(canvas, spec, { onPhase, onDone, lang } = {}) {
    this.c = canvas;
    this.g = canvas.getContext("2d");
    this.spec = spec;
    this.onPhase = onPhase || (() => {});
    this.onDone = onDone || (() => {});
    this.t = 0;
    this.speed = 1;
    this.phase = "";
    this.done = false;
    this.lit = false;
    this.puff = 0;
    this.burn = 0;
    this.smoke = new Smoke();
    this.bong = spec.method === "bong";
    this.T = this.bong ? 8.2 : 13.2;
    this.resize();
    this.prep();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }
  destroy() { cancelAnimationFrame(this.raf); this.dead = true; }
  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = this.c.getBoundingClientRect();
    this.W = r.width; this.H = r.height;
    this.c.width = Math.round(r.width * dpr); this.c.height = Math.round(r.height * dpr);
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sz = sizeOf(this.spec);
    this.k = Math.min((this.W * 0.72) / (sz.len * 1.12), (this.H * 0.42) / 44);
    if (this.G) this.G = jointGeom(this.spec, this.k);
  }
  prep() {
    const sp = this.spec;
    const R = rng(4242);
    const sz = sizeOf(sp);
    const k = this.k;
    const G = jointGeom(sp, k);
    this.G = G;
    // бумага (вид сверху)
    const pw = G.len, ph = (sp.method === "blunt" ? 56 : 44) * k;
    this.paper = { x: this.W / 2 - pw / 2, y: this.H * 0.5 - ph / 2, w: pw, h: ph };
    this.bandY = this.paper.y + ph * 0.66;
    this.grinder = { x: this.W * 0.5, y: this.H * 0.2, r: Math.min(this.W, this.H) * 0.13 };
    // зёрна
    const pal = mixPalette(sp);
    const pick = () => { let r = R(), acc = 0; for (const p of pal) { acc += p.w; if (r <= acc) return p; } return pal[pal.length - 1]; };
    const tob = sp.method === "spliff" ? (sp.tobacco || 0) / 100 : 0;
    const totalG = sp.strains.reduce((a, s) => a + s.g, 0);
    const N = Math.round(clamp(500 + totalG * 380, 500, 1500));
    this.grains = [];
    for (let i = 0; i < N; i++) {
      const u = R();
      let x, y;
      if (this.bong) {
        const a = R() * Math.PI * 2, d = Math.sqrt(R());
        x = this.W / 2 + Math.cos(a) * d * this.bowlS() * 0.85;
        y = this.bowlY() - this.bowlS() * 0.2 + Math.sin(a) * d * this.bowlS() * 0.22 - (1 - d) * this.bowlS() * 0.45;
      } else {
        x = this.paper.x + G.fl + u * (pw - G.fl) * 0.98;
        const half = (G.r0 + (G.r1 - G.r0) * ((x - this.paper.x) / pw)) * 2.1;
        y = this.bandY + (R() + R() + R() - 1.5) / 1.5 * half;
      }
      const isTob = R() < tob;
      const p = pick();
      const col = isTob ? [120 + R() * 40, 72 + R() * 25, 34] : p.c.map((v) => v * (0.6 + R() * 0.75));
      this.grains.push({ x, y, s: (isTob ? 1.4 : 1 + R() * 1.6) * Math.max(0.8, k / 3.2), c: `rgb(${col.map((v) => Math.round(clamp(v, 0, 255))).join(",")})`, tob: isTob, a: R() * 3, d: 0.4 + R() * 0.6, o: R() });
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
      for (let i = 0; i < a.dot.n; i++) {
        const gx = this.grains[Math.floor(R() * this.grains.length)];
        this.extras.push({ x: gx.x + (R() - 0.5) * 6, y: gx.y + (R() - 0.5) * 4, s: a.dot.s * (0.6 + R()) * Math.max(0.8, k / 3.2), c: shade(col, 0.75 + R() * 0.5), o: R(), id });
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
  }
  bowlS() { return Math.min(this.W, this.H) * 0.16; }
  bowlY() { return this.H * 0.62; }
  skip() { if (!this.done) this.t = this.T - 0.01; }
  light() { this.lit = true; this.burn = Math.max(this.burn, 0.02); }
  doPuff() {
    if (!this.lit) this.light();
    this.puff = 1;
    this.burn = Math.min(1, this.burn + 0.08);
    const p = this.tipPos();
    this.smoke.emit(p.x, p.y, 26, 1.5);
  }
  tipPos() {
    if (this.bong) return { x: this.W / 2, y: this.bowlY() - this.bowlS() * 0.6 };
    const G = this.G;
    const L = G.len * (1 - this.burn * 0.72);
    const ang = this.finalAngle;
    const cx = this.W / 2, cy = this.H * 0.5;
    const lx = -G.len / 2 + L + G.r1 * 1.2;
    return { x: cx + Math.cos(ang) * lx * this.finalScale, y: cy + Math.sin(ang) * lx * this.finalScale };
  }
  loop = (now) => {
    if (this.dead) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (!this.done) {
      this.t += dt * this.speed;
      if (this.t >= this.T) { this.t = this.T; this.done = true; this.onDone(); }
    }
    this.time = (this.time || 0) + dt;
    this.puff = Math.max(0, this.puff - dt * 1.6);
    if (this.lit) {
      this.burn = Math.min(1, this.burn + dt * 0.004);
      if (Math.random() < 0.5) { const p = this.tipPos(); this.smoke.emit(p.x, p.y, 1, 0.6); }
    }
    this.smoke.step(dt);
    this.draw();
    this.raf = requestAnimationFrame(this.loop);
  };
  setPhase(p) { if (p !== this.phase) { this.phase = p; this.onPhase(p); } }

  draw() {
    const g = this.g, W = this.W, H = this.H, t = this.t;
    g.clearRect(0, 0, W, H);
    this.drawTray(g);
    if (this.bong) return this.drawBong(g, t);

    const sp = this.spec, G = this.G, P = this.paper;
    // фазы
    const tPaper = easeOut(seg(t, 0.1, 1.0));
    const tGrind = seg(t, 0.6, 3.4);
    const tFilter = seg(t, 1.4, 3.2);
    const tPour = seg(t, 3.4, 6.2);
    const tAdd = seg(t, 5.6, 6.8);
    const tRoll = ease(seg(t, 6.8, 9.6));
    const tTwist = ease(seg(t, 9.6, 10.6));
    const tLift = ease(seg(t, 10.6, 11.8));
    const tTop = seg(t, 11.6, 13.0);
    if (t < 3.4) this.setPhase("grind");
    else if (t < 5.6) this.setPhase("fill");
    else if (t < 6.8) this.setPhase("addons");
    else if (t < 9.6) this.setPhase("roll");
    else if (t < 10.6) this.setPhase("twist");
    else if (t < 13) this.setPhase("toppings");
    else this.setPhase("done");

    this.finalAngle = -0.18 * tLift;
    this.finalScale = 1 + 0.25 * tLift;

    if (tRoll < 1) {
      // бумага
      const px = P.x + (1 - tPaper) * W;
      this.drawFlatPaper(g, px, P, tRoll);
      // фильтр
      if (G.fl > 0) this.drawFilterBuild(g, tFilter, px);
      // зёрна
      const visible = Math.floor(this.grains.length * easeOut(tPour));
      const sx = this.grinder.x;
      g.save();
      const comp = tRoll; // сжатие в цилиндр
      for (let i = 0; i < visible; i++) {
        const q = this.grains[i];
        const landT = clamp((tPour * (this.grains.length + 60) - i) / 60, 0, 1);
        let x = q.x, y = q.y;
        if (landT < 1) {
          const sxp = P.x + G.fl + (i / this.grains.length) * (P.w - G.fl);
          x = lerp(sxp + (q.x - sxp) * 0.2, q.x, landT);
          y = lerp(this.grinder.y + this.grinder.r * 0.9, q.y, landT * landT);
        }
        if (comp > 0) y = lerp(y, this.bandY + (y - this.bandY) * 0.55, comp);
        g.fillStyle = q.c;
        if (q.tob) { g.fillRect(x, y, q.s * 3, q.s * 0.6); }
        else { g.beginPath(); g.ellipse(x, y, q.s, q.s * 0.7, q.a, 0, Math.PI * 2); g.fill(); }
      }
      // добавки
      for (const e of this.extras) {
        if (e.rail) {
          const prog = clamp(tAdd * 1.4, 0, 1);
          g.strokeStyle = e.rail; g.lineWidth = Math.max(2, G.r0 * 0.35); g.lineCap = "round";
          g.beginPath();
          const x0 = P.x + G.fl + 4, x1 = x0 + (P.w - G.fl - 10) * prog;
          for (let x = x0; x <= x1; x += 3) { const y = this.bandY + Math.sin(x * 0.12) * 1.5; x === x0 ? g.moveTo(x, y) : g.lineTo(x, y); }
          g.stroke();
          g.strokeStyle = "rgba(255,255,255,0.5)"; g.lineWidth = 1; g.stroke();
          continue;
        }
        if (e.o > tAdd) continue;
        const fall = clamp((tAdd - e.o) * 6, 0, 1);
        const y = lerp(e.y - 80, e.y, fall * fall);
        g.fillStyle = e.c;
        g.beginPath(); g.ellipse(e.x, comp > 0 ? lerp(y, this.bandY + (y - this.bandY) * 0.55, comp) : y, e.s, e.s * 0.7, e.o * 6, 0, Math.PI * 2); g.fill();
      }
      g.restore();
      // гриндер
      if (t < 6.4) this.drawGrinder(g, tGrind, tPour, t);
      // сворачивающийся лист поверх
      if (tRoll > 0) this.drawRolling(g, tRoll);
    } else {
      // готовый джойнт
      const cx = lerp(P.x + G.len / 2, W / 2, tLift);
      const cy = lerp(this.bandY, H * 0.5, tLift);
      const k = this.k * (1 + 0.25 * tLift);
      drawJoint(g, { ...sp, toppings: sp.toppings }, { x: cx, y: cy, k, angle: this.finalAngle, appear: tTop, time: this.time, burn: this.burn, puff: this.puff, twist: tTwist });
      if (tTwist < 1 && tTwist > 0) {
        // пальцы закручивают кончик — вспышка движения
        const tx = cx + (G.len / 2) * (k / this.k);
        g.strokeStyle = `rgba(255,255,255,${0.5 * Math.sin(tTwist * Math.PI)})`;
        g.lineWidth = 2;
        for (let i = 0; i < 3; i++) {
          g.beginPath(); g.arc(tx + G.r1, cy, G.r1 * (1.6 + i * 0.5), -1 + tTwist * 8 + i, -0.2 + tTwist * 8 + i); g.stroke();
        }
      }
      if (tTop > 0 && tTop < 1 && (sp.toppings || []).length) this.sparkle(g, cx, cy, G.len * (k / this.k), tTop);
      if (t >= this.T && !this.lit) this.drawHint(g);
    }
    this.smoke.draw(g);
  }

  drawTray(g) {
    const W = this.W, H = this.H;
    const m = 10;
    const gr = g.createLinearGradient(0, 0, W, H);
    gr.addColorStop(0, "#1b1424"); gr.addColorStop(0.5, "#241a33"); gr.addColorStop(1, "#140f1c");
    g.fillStyle = gr;
    g.beginPath(); g.roundRect(m, m, W - m * 2, H - m * 2, 22); g.fill();
    g.strokeStyle = "rgba(255,255,255,0.08)"; g.lineWidth = 2; g.stroke();
    // принт подноса
    g.save();
    g.beginPath(); g.roundRect(m, m, W - m * 2, H - m * 2, 22); g.clip();
    g.globalAlpha = 0.07;
    g.fillStyle = "#c6ff3d";
    g.font = `900 ${Math.round(H * 0.16)}px Unbounded, sans-serif`;
    g.textAlign = "center";
    g.fillText("STONE", W / 2, H * 0.36);
    g.fillText("SHOP", W / 2, H * 0.56);
    g.globalAlpha = 0.18;
    const mg = g.createRadialGradient(W * 0.82, H * 0.2, 0, W * 0.82, H * 0.2, H * 0.3);
    mg.addColorStop(0, "#fff7d6"); mg.addColorStop(1, "rgba(255,247,214,0)");
    g.fillStyle = mg; g.fillRect(0, 0, W, H);
    g.restore();
  }

  drawFlatPaper(g, px, P, tRoll) {
    const paper = paperOf(this.spec);
    const rr = this.G.r1;
    const y0 = lerp(P.y, this.bandY - rr, tRoll);
    const hVis = lerp(P.y + P.h, this.bandY + rr, tRoll) - y0;
    g.save();
    g.shadowColor = "rgba(0,0,0,0.4)"; g.shadowBlur = 12; g.shadowOffsetY = 4;
    g.globalAlpha = paper.glass ? 0.75 : 1;
    g.fillStyle = g.createPattern(paperTexture(paper), "repeat");
    if (this.spec.method === "cone" || this.spec.method === "spliff") {
      // конусная заготовка — слегка трапеция
      g.beginPath();
      g.moveTo(px, y0 + P.h * 0.08 * (1 - tRoll)); g.lineTo(px + P.w, y0); g.lineTo(px + P.w, y0 + hVis); g.lineTo(px, y0 + hVis);
      g.closePath(); g.fill();
    } else {
      g.fillRect(px, y0, P.w, hVis);
    }
    g.restore();
    // клеевая полоска
    if (tRoll < 0.9 && !paper.leaf) {
      const shine = clamp((tRoll - 0.6) / 0.25, 0, 1);
      g.fillStyle = `rgba(255,255,255,${0.18 + shine * 0.4})`;
      g.fillRect(px + 2, y0 + 3, P.w - 4, Math.max(2, P.h * 0.06));
      if (shine > 0 && shine < 1) {
        const sx = px + P.w * shine;
        const sg = g.createLinearGradient(sx - 30, 0, sx + 30, 0);
        sg.addColorStop(0, "rgba(255,255,255,0)"); sg.addColorStop(0.5, "rgba(255,255,255,0.9)"); sg.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = sg;
        g.fillRect(sx - 30, y0 + 2, 60, Math.max(3, P.h * 0.08));
      }
    }
  }

  drawFilterBuild(g, tF, px) {
    if (tF <= 0) return;
    const G = this.G, P = this.paper;
    const f = this.spec.filter;
    const x = px + G.fl / 2, y = this.bandY;
    g.save();
    g.translate(x, lerp(y - P.h * 1.1, y, easeOut(clamp(tF * 1.6 - 0.6, 0, 1))));
    const fold = clamp(tF * 1.6, 0, 1);
    if (f === "glass" || f === "wood" || f === "carbon") {
      g.globalAlpha = clamp(tF * 3, 0, 1);
      const r = G.r0;
      g.fillStyle = f === "glass" ? "rgba(190,240,255,0.55)" : f === "wood" ? "#a87444" : "#eee";
      g.beginPath(); g.roundRect(-G.fl / 2 - (f === "glass" ? r * 1.8 : 0), -r, G.fl + (f === "glass" ? r * 1.8 : 0), r * 2, r * 0.4); g.fill();
      g.strokeStyle = "rgba(255,255,255,0.6)"; g.stroke();
    } else {
      // полоска складывается гармошкой «W» и сворачивается
      const w = G.fl, h = G.r0 * 2;
      const unfoldW = w * 3.2;
      const curW = lerp(unfoldW, w, fold);
      g.fillStyle = "#efe3c8";
      g.strokeStyle = "#a8956d";
      g.lineWidth = 1;
      g.beginPath(); g.rect(-curW / 2, -h / 2, curW, h); g.fill(); g.stroke();
      const n = 6;
      for (let i = 1; i < n; i++) {
        const xx = -curW / 2 + (curW * i) / n;
        g.strokeStyle = i % 2 ? "rgba(120,100,60,0.6)" : "rgba(255,255,255,0.6)";
        g.beginPath(); g.moveTo(xx, -h / 2); g.lineTo(xx, h / 2); g.stroke();
      }
      const sg = g.createLinearGradient(0, -h / 2, 0, h / 2);
      sg.addColorStop(0, `rgba(0,0,0,${0.3 * fold})`); sg.addColorStop(0.3, `rgba(255,255,255,${0.3 * fold})`); sg.addColorStop(1, `rgba(0,0,0,${0.35 * fold})`);
      g.fillStyle = sg; g.fillRect(-curW / 2, -h / 2, curW, h);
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
    const fade = t > 6.2 ? 1 - (t - 6.2) / 0.2 : clamp((t - 0.3) * 3, 0, 1);
    g.save();
    g.globalAlpha = clamp(fade, 0, 1);
    g.translate(x, y);
    g.rotate(tilt);
    const r = gr.r;
    // тень
    g.fillStyle = "rgba(0,0,0,0.35)";
    g.beginPath(); g.ellipse(6, 10, r * 1.05, r * 1.05, 0, 0, Math.PI * 2); g.fill();
    // корпус
    const body = g.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r * 1.1);
    body.addColorStop(0, "#9a9aa6"); body.addColorStop(0.6, "#4a4a55"); body.addColorStop(1, "#24242c");
    g.fillStyle = body;
    g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
    // насечка (крутится)
    const spin = tG > 0.25 && tG < 0.95 ? (tG - 0.25) * 30 : tG >= 0.95 ? 0.7 * 30 : 0;
    g.strokeStyle = "rgba(255,255,255,0.25)";
    g.lineWidth = 1.2;
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2 + spin;
      g.beginPath(); g.moveTo(Math.cos(a) * r * 0.86, Math.sin(a) * r * 0.86); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); g.stroke();
    }
    // крышка открыта до помола — видно чашу с шипами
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
      // крышка с логотипом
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
    // бутоны падают в гриндер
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
    // струйка при высыпании
    if (tPour > 0 && tPour < 1) {
      const R = rng(Math.floor(t * 30));
      g.fillStyle = "rgba(120,140,80,0.9)";
      for (let i = 0; i < 26; i++) {
        const yy = y + gr.r * 0.9 + R() * (this.bandY - y - gr.r * 0.9);
        g.fillStyle = this.grains[Math.floor(R() * this.grains.length)].c;
        g.fillRect(x + (R() - 0.5) * 14, yy, 2, 2);
      }
    }
  }

  drawRolling(g, u) {
    // загибающийся край: валик бумаги, который едет снизу вверх и накрывает смесь
    const P = this.paper, G = this.G, paper = paperOf(this.spec);
    const yb = lerp(P.y, this.bandY - G.r1 * 0.6, u);
    // цилиндр (растущее тело)
    if (u > 0.15) {
      const a = clamp((u - 0.15) / 0.6, 0, 1);
      drawJoint(this.g, { ...this.spec, toppings: [] }, { x: P.x + G.len / 2, y: this.bandY, k: this.k, alpha: a, appear: 0, time: 0 });
    }
    // загнутая кромка
    g.save();
    const gr = g.createLinearGradient(0, yb - 8, 0, yb + 8);
    gr.addColorStop(0, "rgba(0,0,0,0.25)"); gr.addColorStop(0.5, paper.base); gr.addColorStop(1, "rgba(0,0,0,0.3)");
    g.fillStyle = gr;
    g.globalAlpha = 1 - clamp((u - 0.8) * 5, 0, 1);
    g.beginPath();
    g.roundRect(P.x, yb - G.r1 * 0.8, P.w, G.r1 * 1.6, G.r1 * 0.8);
    g.fill();
    g.restore();
  }

  sparkle(g, cx, cy, len, tt) {
    const R = rng(Math.floor(this.time * 20));
    g.save();
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < 14; i++) {
      const x = cx + (R() - 0.5) * len, y = cy + (R() - 0.5) * 30;
      const s = 2 + R() * 5;
      g.fillStyle = `rgba(255,${200 + R() * 55},${150 + R() * 100},${0.8 * Math.sin(tt * Math.PI)})`;
      g.beginPath(); g.moveTo(x - s, y); g.lineTo(x, y - s * 0.25); g.lineTo(x + s, y); g.lineTo(x, y + s * 0.25); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s * 0.25, y); g.lineTo(x, y + s); g.lineTo(x - s * 0.25, y); g.closePath(); g.fill();
    }
    g.restore();
  }

  drawHint(g) {
    const p = this.tipPos();
    const a = 0.4 + 0.4 * Math.sin(this.time * 4);
    g.strokeStyle = `rgba(198,255,61,${a})`;
    g.lineWidth = 2;
    g.beginPath(); g.arc(p.x, p.y, 14 + 4 * Math.sin(this.time * 4), 0, Math.PI * 2); g.stroke();
  }

  drawBong(g, t) {
    const tGrind = seg(t, 0.4, 3.2);
    const tBowl = easeOut(seg(t, 2.6, 3.6));
    const tPour = seg(t, 3.6, 6.2);
    const tAdd = seg(t, 5.8, 7.4);
    if (t < 3.6) this.setPhase("grind");
    else if (t < 5.8) this.setPhase("fill");
    else if (t < 8) this.setPhase("addons");
    else this.setPhase("done");
    this.finalAngle = 0; this.finalScale = 1;
    const s = this.bowlS();
    g.save();
    g.globalAlpha = tBowl;
    drawBowl(g, this.spec, { x: this.W / 2, y: this.bowlY() + (1 - tBowl) * 60, s, fill: easeOut(tPour), burn: this.lit, time: this.time, puff: this.puff });
    g.restore();
    // крошки допадают
    if (tPour > 0 && tPour < 1) {
      const R = rng(Math.floor(t * 30));
      for (let i = 0; i < 30; i++) {
        g.fillStyle = this.grains[Math.floor(R() * this.grains.length)].c;
        g.fillRect(this.W / 2 + (R() - 0.5) * 18, this.grinder.y + this.grinder.r + R() * (this.bowlY() - this.grinder.y - this.grinder.r - s * 0.3), 2, 2);
      }
    }
    for (const e of this.extras) {
      if (e.rail || e.o > tAdd) continue;
      g.fillStyle = e.c;
      const a = e.o * 40, d = (e.o * 7) % 1;
      g.beginPath(); g.ellipse(this.W / 2 + Math.cos(a) * d * s * 0.7, this.bowlY() - s * 0.35 + Math.sin(a) * d * s * 0.12, e.s, e.s * 0.7, 0, 0, Math.PI * 2); g.fill();
    }
    if (t < 6.4) {
      this.grinder.x = this.W / 2;
      this.drawGrinderBong(g, tGrind, tPour, t);
    }
    if (t >= this.T && !this.lit) this.drawHint(g);
    this.smoke.draw(g);
  }
  drawGrinderBong(g, tG, tPour, t) {
    const save = this.paper;
    this.paper = { x: this.W / 2 - 1, w: 2, y: 0, h: 0 };
    const G = this.G; this.G = { ...G, fl: 0 };
    this.drawGrinder(g, tG, 0, t);
    this.paper = save; this.G = G;
    void tPour;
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
    drawBowl(g, spec, { x: r.width / 2, y: r.height * 0.45, s: Math.min(r.width, r.height) * 0.28, fill: spec.strains.length ? 1 : 0 });
    return;
  }
  const sz = sizeOf(spec);
  const k = Math.min((r.width * 0.8) / (sz.len * 1.15), (r.height * 0.32) / (sz.r * 2));
  drawJoint(g, spec, { x: r.width / 2 + 6, y: r.height / 2, k, angle: -0.1, appear: 1, time: performance.now() / 1000 });
}
