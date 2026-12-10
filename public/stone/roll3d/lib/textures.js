// Procedural textures (canvas). Everything here is generated once per scene and cached.
import * as THREE from "../vendor/three.module.min.js";
import { rng, hexToRgb, clamp } from "./util.js";

const cache = new Map();
const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };

// periodic value noise: period px×py lattice cells (tileable)
function pnoise(seed) {
  const R = rng(seed), T = new Float32Array(4096);
  for (let i = 0; i < 4096; i++) T[i] = R();
  return (x, y, px, py) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const x0 = ((xi % px) + px) % px, x1 = (x0 + 1) % px, y0 = ((yi % py) + py) % py, y1 = (y0 + 1) % py;
    const h = (a, b) => T[((a * 73856093) ^ (b * 19349663)) & 4095];
    const a = h(x0, y0), b = h(x1, y0), c = h(x0, y1), d = h(x1, y1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

// ——— dark walnut counter: long grain along X, figure, pores. Tileable. ———
export function walnutTexture() {
  if (cache.has("walnut")) return cache.get("walnut");
  const W = 1024, H = 512, c = canvas(W, H), g = c.getContext("2d");
  const img = g.createImageData(W, H), d = img.data;
  const n = pnoise(7), n2 = pnoise(19), n3 = pnoise(31), n4 = pnoise(43);
  // dark, oiled walnut: chocolate brown, low contrast; fine late-wood lines a few mm apart
  const dark = [17, 10, 7], mid = [36, 23, 15], light = [58, 38, 24], amber = [70, 42, 22];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x / W, v = y / H;
      // warp: big slow waves across the grain + cathedral figure
      const w1 = n(u * 3, v * 4, 3, 4) * 1.4 + n(u * 7, v * 10, 7, 10) * 0.45;
      const ring = v * 56 + w1 * 3.2;
      const r = ring - Math.floor(ring);
      const band = Math.pow(Math.abs(r - 0.5) * 2, 6.0); // late wood: thin darker lines
      // long fibre streaks: high freq across, low along
      const fib = n2(u * 16, v * 260, 16, 260) * 0.55 + n2(u * 48, v * 480, 48, 480) * 0.45;
      const fig = n3(u * 4, v * 6, 4, 6) * 0.7 + n4(u * 9, v * 14, 9, 14) * 0.3;
      let k = 0.48 + (fig - 0.5) * 0.5 - band * 0.22 + (fib - 0.5) * 0.3;
      k = clamp(k, 0, 1);
      let col;
      if (k < 0.5) { const t = k / 0.5; col = [dark[0] + (mid[0] - dark[0]) * t, dark[1] + (mid[1] - dark[1]) * t, dark[2] + (mid[2] - dark[2]) * t]; }
      else { const t = (k - 0.5) / 0.5; col = [mid[0] + (light[0] - mid[0]) * t, mid[1] + (light[1] - mid[1]) * t, mid[2] + (light[2] - mid[2]) * t]; }
      const am = clamp((fig - 0.6) * 2, 0, 1) * 0.3; // warm figure patches
      col[0] += (amber[0] - col[0]) * am; col[1] += (amber[1] - col[1]) * am; col[2] += (amber[2] - col[2]) * am;
      const i = (y * W + x) * 4;
      d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  // open pores: tiny dark dashes along the grain (wrap at edges)
  const R = rng(99);
  for (let i = 0; i < 5200; i++) {
    const x = R() * W, y = R() * H, l = 1.5 + R() * 4.5, a = 0.1 + R() * 0.2;
    g.fillStyle = `rgba(6,3,2,${a})`;
    for (const dx of [-W, 0, W]) g.fillRect(x + dx, y, l, 0.6 + R() * 0.5);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  cache.set("walnut", t);
  return t;
}

// ——— rolling paper: fibres, laid lines, gum strip, factory crease. u along length (x), v across (y) ———
// Canvas y=0 is the near (non-gum) edge, y=H the far edge with the gum strip.
export function paperTextures(paper, Wp, vt = Wp / 2) {
  const key = "paper" + paper.id + ":" + Wp.toFixed(1) + ":" + vt.toFixed(1);
  if (cache.has(key)) return cache.get(key);
  const W = 1024, H = 512, c = canvas(W, H), g = c.getContext("2d");
  const base = hexToRgb(paper.base), fib = hexToRgb(paper.fiber);
  const R = rng(paper.id.length * 131 + 17);
  g.fillStyle = paper.base; g.fillRect(0, 0, W, H);
  // cloudy formation (paper is never uniform)
  const n = pnoise(5);
  const img = g.getImageData(0, 0, W, H), d = img.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = n(x / 24, y / 24, W / 24, H / 24) * 0.6 + n(x / 7, y / 7, Math.round(W / 7), Math.round(H / 7)) * 0.4;
    const f = 0.9 + k * 0.17;
    const i = (y * W + x) * 4;
    d[i] = clamp(d[i] * f, 0, 255); d[i + 1] = clamp(d[i + 1] * f, 0, 255); d[i + 2] = clamp(d[i + 2] * f, 0, 255);
  }
  g.putImageData(img, 0, 0);
  // fibres: short slightly curved strokes, darker and lighter
  for (let i = 0; i < 15000; i++) {
    const x = R() * W, y = R() * H, a = (R() - 0.5) * 0.9 + (R() < 0.5 ? 0 : Math.PI), l = 3 + R() * 16;
    const k = R() < 0.7 ? 0.7 + R() * 0.18 : 1.08 + R() * 0.1;
    g.strokeStyle = `rgba(${fib.map((v) => clamp(Math.round(v * k), 0, 255)).join(",")},${0.14 + R() * 0.3})`;
    g.lineWidth = 0.5 + R() * 0.9;
    g.beginPath(); g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + (R() - 0.5) * 3, y + Math.sin(a) * l * 0.5 + (R() - 0.5) * 3, x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  // a few darker hemp shives
  for (let i = 0; i < 140; i++) {
    g.fillStyle = `rgba(${fib.map((v) => Math.round(v * 0.55)).join(",")},${0.25 + R() * 0.3})`;
    const x = R() * W, y = R() * H;
    g.save(); g.translate(x, y); g.rotate((R() - 0.5) * 0.8); g.fillRect(0, 0, 1.5 + R() * 4, 0.7 + R() * 0.8); g.restore();
  }
  // laid lines along the length (watermark), ~1.1 mm apart
  const pxPerMm = H / Wp;
  g.strokeStyle = `rgba(${base.map((v) => Math.round(v * 0.86)).join(",")},0.16)`;
  g.lineWidth = 1;
  for (let y = 0; y < H; y += pxPerMm * 1.1) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y + 0.5); g.stroke(); }
  g.strokeStyle = `rgba(255,255,255,0.05)`;
  for (let y = pxPerMm * 0.55; y < H; y += pxPerMm * 1.1) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  // factory crease along the middle
  const cy = (vt / Wp) * H;
  g.fillStyle = "rgba(60,45,25,0.12)"; g.fillRect(0, cy - 1, W, 2);
  g.fillStyle = "rgba(255,250,235,0.10)"; g.fillRect(0, cy + 1, W, 1.5);
  // gum strip at the far edge: smoother, slightly darker/yellower band
  const gumPx = 2.4 * pxPerMm;
  const gr = g.createLinearGradient(0, H - gumPx - 3, 0, H);
  gr.addColorStop(0, "rgba(120,95,40,0)"); gr.addColorStop(0.15, "rgba(150,120,50,0.16)"); gr.addColorStop(1, "rgba(150,120,50,0.2)");
  g.fillStyle = gr; g.fillRect(0, H - gumPx - 3, W, gumPx + 3);
  // cut edge: thin darker line at both long edges
  g.fillStyle = "rgba(70,55,30,0.35)"; g.fillRect(0, 0, W, 1.5);
  g.fillStyle = "rgba(60,45,22,0.55)"; g.fillRect(0, H - 2.5, W, 2.5);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  const out = { map, gumV: 1 - gumPx / H };
  cache.set(key, out);
  return out;
}

// ——— card (crutch) ———
export function cardTexture() {
  if (cache.has("card")) return cache.get("card");
  const c = canvas(256, 256), g = c.getContext("2d"), R = rng(3);
  g.fillStyle = "#e6dcc6"; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2200; i++) {
    g.fillStyle = `rgba(${120 + R() * 60},${100 + R() * 50},${70 + R() * 40},${0.08 + R() * 0.12})`;
    g.fillRect(R() * 256, R() * 256, 1 + R() * 2, 1 + R());
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  cache.set("card", t);
  return t;
}

// ——— diamond knurl normal map (tileable) ———
export function knurlNormal() {
  if (cache.has("knurl")) return cache.get("knurl");
  const W = 128, H = 128, c = canvas(W, H), g = c.getContext("2d");
  const img = g.createImageData(W, H), d = img.data;
  const hgt = (x, y) => {
    // two crossing groove families at ±45° → pyramids
    const a = ((x + y) / 16) % 1, b = ((x - y + 1024) / 16) % 1;
    const ta = 1 - Math.abs(a - 0.5) * 2, tb = 1 - Math.abs(b - 0.5) * 2;
    return Math.min(ta, tb);
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = hgt(x + 1, y) - hgt(x - 1, y), dy = hgt(x, y + 1) - hgt(x, y - 1);
    let nx = -dx * 3.2, ny = -dy * 3.2, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * W + x) * 4;
    d[i] = (nx * 0.5 + 0.5) * 255; d[i + 1] = (ny * 0.5 + 0.5) * 255; d[i + 2] = (nz * 0.5 + 0.5) * 255; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace;
  cache.set("knurl", t);
  return t;
}

// ——— concentric lathe marks for the grinder lid top (roughness + bump) ———
export function latheRings() {
  if (cache.has("lathe")) return cache.get("lathe");
  const S = 512, c = canvas(S, S), g = c.getContext("2d"), R = rng(12);
  const img = g.createImageData(S, S), d = img.data;
  const rr = new Float32Array(400);
  for (let i = 0; i < 400; i++) rr[i] = R();
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const r = Math.hypot(x - S / 2, y - S / 2) / (S / 2);
    const k = r * 260, i0 = Math.floor(k) % 400;
    const v = 150 + rr[i0] * 40 + Math.sin(k * Math.PI * 2) * 12;
    const i = (y * S + x) * 4;
    d[i] = d[i + 1] = d[i + 2] = clamp(v, 0, 255); d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  cache.set("lathe", t);
  return t;
}

// soft round sprite (smoke / glow)
export function softSprite() {
  if (cache.has("soft")) return cache.get("soft");
  const S = 128, c = canvas(S, S), g = c.getContext("2d");
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.35, "rgba(255,255,255,0.55)"); gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  cache.set("soft", t);
  return t;
}
