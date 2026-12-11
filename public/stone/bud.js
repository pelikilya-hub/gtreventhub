// Процедурная шишка: чашечки, сахарные листья, рыльца, трихомы.
// Модель в единицах «высота шишки ≈ 1», рисуется в любом масштабе:
// чем крупнее зум, тем больше трихом догенерируется (детерминированно по seed).

export function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360; s /= 100; l /= 100;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
function rgbToHsl(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return { h: 0, s: 0, l: l * 100 };
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: s * 100, l: l * 100 };
}
// смешение в RGB, чтобы зелёный→фиолетовый шёл через тёмный, а не через радугу
function mixHsl(a, b, t) {
  const A = hslToRgb(a.h, a.s, a.l), B = hslToRgb(b.h, b.s, b.l);
  return rgbToHsl(...A.map((v, i) => v + (B[i] - v) * t));
}
const hsl = (h, s, l, a = 1) => `hsla(${h.toFixed(1)},${s.toFixed(1)}%,${l.toFixed(1)}%,${a})`;
// цвет HSL, поверх которого уже лёг сахарный налёт rgb(232,240,226) с непрозрачностью f
const FROST = [232 / 255, 240 / 255, 226 / 255];
function frosted(h, s, l, f) {
  const c = hslToRgb(h, clamp(s, 0, 100), clamp(l, 0, 100));
  return `rgb(${c.map((v, i) => Math.round((v * (1 - f) + FROST[i] * f) * 255)).join(",")})`;
}

function profile(shape, t) {
  const s = Math.sin(Math.PI * clamp(t, 0, 1));
  if (shape === "spear") return 0.27 * Math.pow(Math.sin(Math.PI * Math.pow(clamp(t, 0, 1), 0.85)), 0.8) * (0.5 + 0.5 * t);
  if (shape === "fox") return (0.25 * Math.pow(s, 0.75) + 0.035 * Math.max(0, Math.sin(t * 22))) * (0.6 + 0.4 * t);
  return 0.34 * Math.pow(Math.sin(Math.PI * (0.05 + 0.9 * t)), 0.7) * (0.72 + 0.36 * t);
}

export function buildBud(p) {
  const R = rng(p.seed * 7919 + 13);
  const shape = p.shape || "round";
  const H = shape === "round" ? 0.86 : 1.0;
  const top = -H / 2;
  const items = [];
  const rmax = 0.36;

  // силуэт
  const sil = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    sil.push([profile(shape, t) * 0.9, top + t * H]);
  }

  const purpleAt = (x, y, k) => {
    const n = Math.sin(x * 23 + p.seed) * Math.cos(y * 17 - p.seed * 0.3) * 0.5 + 0.5;
    return clamp(p.purple * (0.55 + 0.9 * n) * k, 0, 1);
  };

  // кластеры чашечек: каждая «шишечка» на поверхности — купол из 8–15 прицветников
  const nCl = shape === "round" ? 86 : 100;
  let ci = 0;
  for (let c = 0; c < nCl; c++) {
    const t = 0.04 + 0.92 * R();
    const th = c < nCl * 0.18 ? R() * Math.PI * 2 : Math.acos(R() * 2 - 1);
    const r0 = profile(shape, t);
    const cxl = r0 * Math.cos(th), czl = r0 * Math.sin(th), cyl = top + t * H;
    if (czl < -0.6 * r0) continue;
    const cr = (0.055 + 0.04 * R()) * (0.6 + 0.5 * (r0 / rmax));
    const m = 9 + Math.floor(R() * 7);
    // касательные: вдоль окружности и вдоль высоты
    const tx = -Math.sin(th), tz = Math.cos(th);
    for (let k = 0; k < m; k++) {
      const a = R() * Math.PI * 2, d = Math.sqrt(R());
      const ox = Math.cos(a) * d * cr, oy = Math.sin(a) * d * cr * 1.1;
      const bulge = (1 - d * d) * cr * 0.6;
      const px = cxl + tx * ox + Math.cos(th) * bulge;
      const pz = czl + tz * ox + Math.sin(th) * bulge;
      const py = cyl + oy;
      const front = r0 > 0.001 ? clamp(pz / (r0 + cr), -1, 1) : 0;
      const size = (0.075 + 0.055 * R()) * (0.6 + 0.5 * (r0 / rmax)) * (1 - 0.3 * d);
      const dx = (tx * ox) / cr * 0.9 + Math.cos(th) * 0.55 * (1 - Math.abs(Math.sin(th)) * 0.5);
      const dy = -1.05 + (oy / cr) * 0.35 + t * 0.2;
      const ang = Math.atan2(dx, -dy);
      const pur = purpleAt(px, py, 0.8 + 0.4 * (1 - front));
      const gg = p.g;
      const col = mixHsl({ h: gg[0] + (R() - 0.5) * 12, s: gg[1] + (R() - 0.5) * 10, l: gg[2] + (R() - 0.5) * 8 - d * 5 }, { h: 288, s: 38, l: 24 }, pur);
      items.push({
        kind: "cal", i: ci, x: px, y: py, z: pz, L: size, W: size * (0.58 + 0.14 * R()), ang,
        lit: clamp(0.45 + 0.55 * (front * 0.5 + 0.5) + (1 - d) * 0.12, 0, 1.1), col, t,
        pistils: buildPistils(R, p, t, front * (d < 0.5 ? 1 : 0.3)),
        tseed: p.seed * 100003 + ci * 131,
      });
      ci++;
    }
  }

  // сахарные листья
  const nLeaf = 12 + Math.floor(R() * 7);
  for (let k = 0; k < nLeaf; k++) {
    const t = 0.25 + 0.7 * R();
    const side = R() < 0.5 ? -1 : 1;
    const th = side > 0 ? (R() - 0.5) * 1.3 : Math.PI + (R() - 0.5) * 1.3;
    const r0 = profile(shape, t) * 0.85;
    const pz = r0 * Math.sin(th);
    const px = r0 * Math.cos(th);
    const py = top + t * H;
    const len = 0.12 + 0.12 * R();
    const ang = side * (0.6 + 0.9 * R()) - 0.1;
    const pur = clamp(p.purple * 1.25 * (0.5 + R()), 0, 1);
    items.push({
      kind: "leaf", x: px, y: py, z: pz - 0.02, len, w: len * (0.18 + 0.08 * R()), ang, bend: (R() - 0.5) * 0.6,
      col: mixHsl({ h: p.g[0] + 6, s: p.g[1] - 4, l: p.g[2] - 9 }, { h: 290, s: 34, l: 20 }, pur),
      tseed: p.seed * 7717 + k * 31, teeth: 9 + Math.floor(R() * 6),
    });
  }

  items.sort((a, b) => a.z - b.z);
  return { p, items, sil, top, H };
}

function buildPistils(R, p, t, front) {
  const out = [];
  const chance = (0.12 + 0.3 * (1 - t) + 0.1 * (1 - Math.abs(front))) * 0.8;
  let n = R() < chance ? 1 + (R() < 0.35 ? 1 : 0) : 0;
  for (let k = 0; k < n; k++) {
    const len = 0.035 + 0.06 * R();
    const a0 = (R() - 0.5) * 1.6;
    const curl = (R() - 0.5) * 1.7; // волос, а не пружинка
    const tone = R();
    out.push({ len, a0, curl, tone });
  }
  return out;
}

// ——— рисование ———

// прицветник: налитое основание и заострённый кончик (капля, а не лист салата)
function calyxPath(ctx, L, W) {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(W * 1.02, -L * 0.1, W * 0.5, -L * 0.74, 0, -L);
  ctx.bezierCurveTo(-W * 0.5, -L * 0.74, -W * 1.02, -L * 0.1, 0, 0);
  ctx.closePath();
}

function leafPath(ctx, len, w, bend, teeth) {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  const pts = [];
  for (let s = 0; s <= teeth; s++) {
    const u = s / teeth;
    const half = Math.sin(Math.PI * Math.pow(u, 0.8)) * w * 0.5;
    const tooth = s % 1 === 0 ? 1 : 0;
    const cx = Math.sin(u * Math.PI) * bend * len * 0.3;
    pts.push([cx, -u * len, half * (0.8 + 0.2 * tooth)]);
  }
  for (let s = 0; s < pts.length; s++) {
    const [cx, y, h] = pts[s];
    ctx.lineTo(cx + h, y + len * 0.02);
    if (s < pts.length - 1) ctx.lineTo(cx + h * 0.72, y - len / teeth * 0.5);
  }
  for (let s = pts.length - 1; s >= 0; s--) {
    const [cx, y, h] = pts[s];
    ctx.lineTo(cx - h * 0.72, y - len / teeth * 0.5);
    ctx.lineTo(cx - h, y + len * 0.02);
  }
  ctx.closePath();
}

const LAMPS = {
  studio: { key: [255, 248, 235], fill: 0.0, tri: [248, 248, 242], amber: [214, 160, 92], tint: null },
  uv: { key: [200, 170, 255], fill: 0.0, tri: [190, 255, 255], amber: [255, 120, 230], tint: "rgba(70,0,170,0.38)" },
  sun: { key: [255, 225, 170], fill: 0.0, tri: [255, 246, 220], amber: [240, 150, 50], tint: "rgba(255,150,40,0.12)" },
};

// Рисует шишку в ctx. o: {cx, cy, S (px на единицу), w, h, lamp, shadow}
export function renderBud(ctx, model, o) {
  const { p, items, sil } = model;
  const S = o.S, cx = o.cx, cy = o.cy, w = o.w, h = o.h;
  const lamp = LAMPS[o.lamp || "studio"];
  const view = { x0: -40, y0: -40, x1: w + 40, y1: h + 40 };
  const inView = (x, y, r) => x + r > view.x0 && x - r < view.x1 && y + r > view.y0 && y - r < view.y1;

  const layer = document.createElement("canvas");
  layer.width = w; layer.height = h;
  const g = layer.getContext("2d");
  g.lineCap = "round"; g.lineJoin = "round";

  // стебель
  g.save();
  g.translate(cx, cy + (model.top + model.H) * S);
  const sg = g.createLinearGradient(-0.03 * S, 0, 0.03 * S, 0);
  sg.addColorStop(0, "#3d4a22"); sg.addColorStop(0.5, "#8a9a52"); sg.addColorStop(1, "#2f3a1a");
  g.fillStyle = sg;
  g.beginPath();
  g.moveTo(-0.028 * S, -0.06 * S); g.lineTo(0.028 * S, -0.06 * S); g.lineTo(0.022 * S, 0.07 * S); g.lineTo(-0.03 * S, 0.055 * S);
  g.closePath(); g.fill();
  g.fillStyle = "#c9cf95";
  g.beginPath(); g.ellipse(-0.004 * S, 0.062 * S, 0.026 * S, 0.008 * S, -0.25, 0, Math.PI * 2); g.fill();
  g.restore();

  // тёмное ядро между чашечками
  g.save();
  g.translate(cx, cy);
  g.beginPath();
  sil.forEach(([x, y], k) => (k ? g.lineTo(x * S, y * S) : g.moveTo(x * S, y * S)));
  for (let k = sil.length - 1; k >= 0; k--) g.lineTo(-sil[k][0] * S, sil[k][1] * S);
  g.closePath();
  const core = mixHsl({ h: p.g[0], s: p.g[1], l: p.g[2] }, { h: 288, s: 38, l: 24 }, p.purple * 0.6);
  const cg = g.createRadialGradient(-0.08 * S, -0.1 * S, 0, 0, 0, 0.45 * S);
  cg.addColorStop(0, hsl(core.h, core.s * 0.9, core.l * 0.8));
  cg.addColorStop(1, hsl(core.h, core.s * 0.8, core.l * 0.35));
  g.fillStyle = cg;
  g.fill();
  g.restore();

  const trich = [];
  const zoom = S / 520;
  const densMul = clamp(zoom * zoom * 0.5, 1, 3.2);

  for (const it of items) {
    const X = cx + it.x * S, Y = cy + it.y * S;
    if (it.kind === "cal") {
      const L = it.L * S, W = it.W * S;
      if (!inView(X, Y, L * 1.6)) continue;
      // оси чашечки одной матрицей (translate · rotate · translate(0, 0.35 L)) — без save/restore на каждую
      const ca = Math.cos(it.ang), sa = Math.sin(it.ang);
      const ex = X - sa * L * 0.35, ey = Y + ca * L * 0.35;
      g.setTransform(ca, sa, -sa, ca, ex, ey);
      const c = it.col;
      const lit = it.lit;
      // свет сверху-слева в локальных осях чашечки
      const lx = -0.6 * ca - 0.8 * sa, ly = 0.6 * sa - 0.8 * ca;
      // контактная тень на соседей позади: глубина между чашечками (на самых мелких — незаметна)
      if (L > 8) {
        g.transform(1.16, 0, 0, 1.08, -lx * W * 0.16, -ly * L * 0.08 + L * 0.04);
        calyxPath(g, L, W);
        g.fillStyle = "rgba(4,6,2,0.3)"; g.fill();
        g.setTransform(ca, sa, -sa, ca, ex, ey);
      }
      calyxPath(g, L, W);
      // тело — матовое и непрозрачное: основание в тени соседей, к кончику светлее;
      // сахарный налёт (лёгкая матовость, сильнее на свету) подмешан прямо в цвета градиента — одна заливка вместо двух
      const fr = 0.02 + 0.06 * p.frost * lit;
      const body = g.createLinearGradient(0, 0, 0, -L);
      body.addColorStop(0, frosted(c.h, c.s * 0.8, c.l * 0.34, fr));
      body.addColorStop(0.42, frosted(c.h, c.s * 0.84, c.l * (0.78 + 0.2 * lit), fr));
      body.addColorStop(1, frosted(c.h, c.s * 0.74, clamp(c.l * (0.92 + 0.22 * lit), 0, 72), fr));
      g.fillStyle = body;
      g.fill();
      // объём: освещённый бок и затенённый
      // + узкая светлая полоса у освещённого края — контровая кромка «бесплатно», в той же заливке
      const vol = g.createLinearGradient(lx * W * 0.55, -L * 0.5 + ly * L * 0.45, -lx * W * 0.55, -L * 0.5 - ly * L * 0.45);
      vol.addColorStop(0, `rgba(250,250,232,${0.1 + 0.2 * lit})`);
      vol.addColorStop(0.09, `rgba(255,248,230,${0.08 + 0.12 * lit})`);
      vol.addColorStop(0.5, "rgba(0,0,0,0)");
      vol.addColorStop(1, "rgba(0,0,0,0.34)");
      g.fillStyle = vol;
      g.fill();
      // контровая кромка штрихом — только на крупных чашечках (L > 60: макро, крупный герой): штрих градиентом дорогой,
      // а на мастере миниатюр (L ≈ 9–42 px) и шторке её заменяет светлая полоса объёма выше
      if (L > 60) {
        const rim = g.createLinearGradient(lx * W * 0.5, -L * 0.5 + ly * L * 0.5, 0, -L * 0.5);
        rim.addColorStop(0, `rgba(240,246,225,${0.3 * lit})`);
        rim.addColorStop(1, "rgba(240,246,225,0)");
        g.strokeStyle = rim;
        g.lineWidth = Math.max(0.6, L * 0.03);
        g.stroke();
      }
      // клеточная фактура на крупном зуме
      if (L > 110) {
        const Rc = rng(it.tseed + 5);
        g.save();
        g.clip();
        g.fillStyle = hsl(c.h, c.s, c.l * 0.7, 0.22);
        const nc = Math.min(140, Math.round(L / 3));
        for (let q = 0; q < nc; q++) {
          const uu = Rc(), vv = Rc() * 2 - 1;
          const hw = Math.sin(Math.PI * Math.pow(uu, 0.7)) * W * 0.5;
          g.beginPath();
          g.ellipse(vv * hw, -uu * L, L * 0.012 + Rc() * L * 0.01, L * 0.02 + Rc() * L * 0.012, it.ang * 0, 0, Math.PI * 2);
          g.fill();
        }
        g.restore();
      }
      // прожилка
      if (L > 14) {
        g.strokeStyle = hsl(c.h, c.s, c.l * 0.55, 0.28);
        g.lineWidth = Math.max(0.6, L * 0.02);
        g.beginPath(); g.moveTo(0, -L * 0.1); g.quadraticCurveTo(W * 0.08, -L * 0.5, 0, -L * 0.9); g.stroke();
      }
      // рыльца
      // рыльца: тонкий волос, сужается к кончику, светлая сторона к свету
      const w0 = Math.max(0.55, 0.0026 * S);
      for (const ps of it.pistils) {
        const len = ps.len * S, cu = ps.curl;
        const pc = pistilColor(p.pistil, ps.tone);
        g.translate(0, -L * 0.92);
        g.rotate(ps.a0);
        const bx = (t) => { const u = 1 - t; return [3 * u * t * (u * 0.35 + t * 0.6) * len * cu + t * t * t * 0.2 * len * cu, -(3 * u * u * t * 0.4 + 3 * u * t * t * 0.75 + t * t * t) * len]; };
        if (w0 < 1.5) {
          // мелкий масштаб (миниатюры, карточки): сужение волоса тоньше пикселя не видно —
          // одна ломаная на тон, два штриха вместо двенадцати
          g.beginPath(); g.moveTo(0, 0);
          for (let sI = 1; sI <= 6; sI++) { const [nx, ny] = bx(sI / 6); g.lineTo(nx, ny); }
          g.strokeStyle = pc.dark; g.lineWidth = w0 * 0.62; g.stroke();
          g.strokeStyle = pc.light; g.lineWidth = w0 * 0.28; g.stroke();
        } else {
          let [qx, qy] = [0, 0];
          for (let sI = 1; sI <= 6; sI++) {
            const [nx, ny] = bx(sI / 6), wq = w0 * (1 - sI * 0.11);
            g.strokeStyle = pc.dark; g.lineWidth = wq;
            g.beginPath(); g.moveTo(qx, qy); g.lineTo(nx, ny); g.stroke();
            g.strokeStyle = pc.light; g.lineWidth = wq * 0.45;
            g.beginPath(); g.moveTo(qx - wq * 0.15, qy); g.lineTo(nx - wq * 0.15, ny); g.stroke();
            qx = nx; qy = ny;
          }
        }
        g.setTransform(ca, sa, -sa, ca, ex, ey);
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      collectTrichomes(trich, it, X, Y, S, densMul, p, "cal", inView);
    } else {
      const len = it.len * S;
      if (!inView(X, Y, len * 1.3)) continue;
      g.save();
      g.translate(X, Y);
      g.rotate(it.ang);
      leafPath(g, len, it.w * S, it.bend, it.teeth);
      const c = it.col;
      const lg = g.createLinearGradient(-it.w * S * 0.5, 0, it.w * S * 0.5, 0);
      lg.addColorStop(0, hsl(c.h, c.s, c.l * 0.7));
      lg.addColorStop(0.5, hsl(c.h, c.s * 0.9, c.l + 8));
      lg.addColorStop(1, hsl(c.h, c.s, c.l * 0.6));
      g.fillStyle = lg;
      g.fill();
      g.fillStyle = `rgba(255,255,255,${0.05 + 0.1 * p.frost})`;
      g.fill();
      g.strokeStyle = hsl(c.h, c.s * 0.6, c.l + 14, 0.5);
      g.lineWidth = Math.max(0.6, 0.003 * S);
      g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(it.bend * len * 0.3, -len * 0.5, 0, -len * 0.97); g.stroke();
      g.restore();
      collectTrichomes(trich, it, X, Y, S, densMul * 0.6, p, "leaf", inView);
    }
  }

  // свет: ключевой слева сверху, тень снизу справа
  g.save();
  g.globalCompositeOperation = "source-atop";
  const R0 = 0.55 * S;
  const lg2 = g.createRadialGradient(cx - 0.18 * S, cy - 0.3 * S, 0.02 * S, cx + 0.05 * S, cy + 0.08 * S, R0);
  lg2.addColorStop(0, `rgba(${lamp.key.join(",")},0.22)`);
  lg2.addColorStop(0.5, "rgba(0,0,0,0)");
  lg2.addColorStop(1, "rgba(0,0,0,0.5)");
  g.fillStyle = lg2;
  g.fillRect(0, 0, w, h);
  if (lamp.tint) { g.fillStyle = lamp.tint; g.fillRect(0, 0, w, h); }
  g.restore();

  drawTrichomes(g, trich, S, lamp, cx, cy, o.lamp === "uv");

  if (o.shadow) {
    ctx.save();
    const sh = ctx.createRadialGradient(cx, cy + (model.top + model.H) * S + 0.05 * S, 0, cx, cy + (model.top + model.H) * S + 0.05 * S, 0.4 * S);
    sh.addColorStop(0, "rgba(0,0,0,0.55)");
    sh.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = sh;
    ctx.beginPath();
    ctx.ellipse(cx, cy + (model.top + model.H) * S + 0.05 * S, 0.38 * S, 0.07 * S, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.drawImage(layer, 0, 0);
}

function pistilColor(base, tone) {
  // tone: 0 — светлые молодые, 1 — тёмные зрелые
  const c = hexToRgb(base);
  const k = tone < 0.25 ? 1.25 : tone > 0.8 ? 0.62 : 1;
  const straw = [196, 168, 128]; // чуть приглушаем к соломенному — без «мармеладного» оранжа
  const L = c.map((v, i) => clamp(Math.round((v * 0.82 + straw[i] * 0.18) * k + (tone < 0.25 ? 22 : 0)), 0, 255));
  const D = L.map((v) => Math.round(v * 0.5));
  return { light: `rgb(${L.join(",")})`, dark: `rgb(${D.join(",")})` };
}

export function hexToRgb(h) {
  const n = parseInt(h.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function collectTrichomes(out, it, X, Y, S, densMul, p, kind, inView) {
  const R = rng(it.tseed);
  const base = Math.round((kind === "cal" ? 20 : 26) * (0.25 + p.frost));
  const n = Math.round(base * densMul);
  const L = (kind === "cal" ? it.L : it.len) * S;
  const W = (kind === "cal" ? it.W : it.w) * S;
  const ca = Math.cos(it.ang), sa = Math.sin(it.ang);
  const off = kind === "cal" ? L * 0.35 : 0;
  for (let k = 0; k < n; k++) {
    let u = R(), v = R() * 2 - 1;
    const r1 = R(), r2 = R(), r3 = R(), r4 = R();
    if (kind === "leaf") u = Math.pow(u, 1.6); // гуще у основания листа
    const halfW = kind === "cal" ? Math.sin(Math.PI * Math.pow(u, 0.7)) * W * 0.5 : Math.sin(Math.PI * Math.pow(u, 0.8)) * W * 0.5;
    const lx = v * halfW * 0.95;
    const ly = -u * L * 0.96 + off;
    const x = X + lx * ca - ly * sa;
    const y = Y + lx * sa + ly * ca;
    if (!inView(x, y, 30)) continue;
    const dir = it.ang + v * 1.3 + (r1 - 0.5) * 0.9;
    const stalk = (0.0035 + 0.0055 * r2) * (0.25 + 0.75 * Math.abs(v)) * S;
    const head = (0.0011 + 0.0009 * r3) * S;
    const m = r4 < p.amber ? 2 : r4 < p.amber + 0.18 ? 0 : 1; // 0 clear, 1 cloudy, 2 amber
    out.push(x, y, dir, stalk, head, m, kind === "leaf" ? 0.75 : 1);
  }
}

function drawTrichomes(g, t, S, lamp, cx, cy, uv) {
  const n = t.length / 7;
  if (!n) return;
  const headPx = 0.0015 * S;
  const tri = lamp.tri, am = lamp.amber;
  // свет сверху-слева: головки на освещённой стороне дают блик, в тени — почти не видны
  // + у каждой головки свой разброс (тень соседей, расфокус) — без ровного «снега»
  const shadeAt = (x, y, f, i = 0) => clamp(1 - ((x - cx) / S * 0.6 + (y - cy) / S * 0.9) * 0.8, 0.35, 1.1) * f * (0.5 + 0.62 * (((i * 2654435761) >>> 0) / 4294967296));
  if (headPx < 1.1) {
    // мелкий масштаб — матовый иней, плотнее на свету (без «снега»)
    const B = [[], [], []];
    for (let i = 0; i < t.length; i += 7) { const sh = shadeAt(t[i], t[i + 1], t[i + 6], i); B[sh > 0.85 ? 2 : sh > 0.6 ? 1 : 0].push(i); }
    B.forEach((list, b) => {
      g.fillStyle = `rgba(${tri.join(",")},${[0.16, 0.3, 0.46][b]})`;
      g.beginPath();
      for (const i of list) { const sz = Math.max(0.6, t[i + 4] * 1.4); g.rect(t[i] - sz / 2, t[i + 1] - sz / 2, sz, sz); }
      g.fill();
    });
    g.fillStyle = `rgba(${am.join(",")},0.5)`;
    g.beginPath();
    for (let i = 0; i < t.length; i += 7) if (t[i + 5] === 2) g.rect(t[i] - 0.5, t[i + 1] - 0.5, 1, 1);
    g.fill();
    return;
  }
  // ножки: тонкое стекло
  g.lineCap = "round";
  g.strokeStyle = uv ? "rgba(150,230,255,0.22)" : "rgba(226,236,220,0.26)";
  g.beginPath();
  for (let i = 0; i < t.length; i += 7) {
    const x = t[i], y = t[i + 1], a = t[i + 2], l = t[i + 3];
    g.moveTo(x, y); g.lineTo(x + Math.sin(a) * l, y - Math.cos(a) * l);
  }
  g.lineWidth = Math.max(0.5, headPx * 0.4);
  g.stroke();
  const big = headPx > 5;
  if (!big) {
    // головки пачками (тип × свет): полупрозрачные шарики + точечный блик
    const A = { 0: [0.08, 0.13, 0.19], 1: [0.18, 0.3, 0.42], 2: [0.14, 0.24, 0.32] };
    const P = new Map(), HL = [[], [], []];
    for (let i = 0; i < t.length; i += 7) {
      const x = t[i], y = t[i + 1], a = t[i + 2], l = t[i + 3], m = t[i + 5];
      const hx = x + Math.sin(a) * l, hy = y - Math.cos(a) * l;
      const sh = shadeAt(hx, hy, t[i + 6], i), b = sh > 0.85 ? 2 : sh > 0.6 ? 1 : 0;
      const k = m * 3 + b;
      (P.get(k) || P.set(k, []).get(k)).push(hx, hy, t[i + 4]);
      if (b > 0 && t[i + 4] > 0.9) HL[b].push(hx, hy, t[i + 4]);
    }
    for (const [k, L] of P) {
      const m = Math.floor(k / 3), b = k % 3, c = m === 2 ? am : tri;
      g.fillStyle = `rgba(${c.join(",")},${A[m][b]})`;
      g.beginPath();
      // головка мельче ~2.5 px — квадрат той же площади (√π·r): после сглаживания не отличить от круга, а дуга дорогая
      for (let j = 0; j < L.length; j += 3) {
        const r = L[j + 2];
        if (r < 1.25) { const q = r * 1.77; g.rect(L[j] - q / 2, L[j + 1] - q / 2, q, q); }
        else { g.moveTo(L[j] + r, L[j + 1]); g.arc(L[j], L[j + 1], r, 0, Math.PI * 2); }
      }
      g.fill();
    }
    HL.forEach((L, b) => {
      if (!L.length) return;
      g.fillStyle = `rgba(255,255,255,${b === 2 ? 0.62 : 0.3})`;
      g.beginPath();
      for (let j = 0; j < L.length; j += 3) { const r = L[j + 2] * 0.3; g.moveTo(L[j] - L[j + 2] * 0.35 + r, L[j + 1] - L[j + 2] * 0.38); g.arc(L[j] - L[j + 2] * 0.35, L[j + 1] - L[j + 2] * 0.38, r, 0, Math.PI * 2); }
      g.fill();
    });
    return;
  }
  // крупный план: стеклянные бусины — прозрачное тело, светлая кромка, маленький блик
  for (let i = 0; i < t.length; i += 7) {
    const x = t[i], y = t[i + 1], a = t[i + 2], l = t[i + 3], r = t[i + 4], m = t[i + 5];
    const hx = x + Math.sin(a) * l, hy = y - Math.cos(a) * l;
    const shade = clamp(shadeAt(hx, hy, t[i + 6], i), 0, 1);
    const c = m === 2 ? am : tri, body = [0.08, 0.28, 0.4][m];
    const gr = g.createRadialGradient(hx - r * 0.35, hy - r * 0.4, r * 0.03, hx, hy, r);
    gr.addColorStop(0, `rgba(255,255,255,${0.75 * shade})`);
    gr.addColorStop(0.12, `rgba(${c.join(",")},${(body + 0.1) * shade})`);
    gr.addColorStop(0.7, `rgba(${c.join(",")},${body * shade})`);
    gr.addColorStop(0.9, `rgba(255,255,255,${0.22 * shade})`);
    gr.addColorStop(1, `rgba(${Math.round(c[0] * 0.4)},${Math.round(c[1] * 0.42)},${Math.round(c[2] * 0.36)},${0.4 * shade})`);
    g.fillStyle = gr;
    g.beginPath();
    g.arc(hx, hy, r, 0, Math.PI * 2);
    g.fill();
  }
}

// кэш миниатюр
const thumbCache = new Map();
const modelCache = new Map();
export function getModel(strain) {
  if (!modelCache.has(strain.id)) modelCache.set(strain.id, buildBud(strain.bud));
  return modelCache.get(strain.id);
}
// Мастер-миниатюра 360 px: мелкие размеры (конструктор, корзина, гриндер) — её уменьшенные копии,
// так на сорт приходится один тяжёлый рендер. thumbs.js кладёт мастера в Cache Storage
// (thumbHooks.onRender) и возвращает их при повторном визите (primeThumb).
export const THUMB_MASTER = 360;
export const thumbHooks = { onRender: null };
export const hasThumb = (strain, lamp = "studio") => thumbCache.has(strain.id + THUMB_MASTER + lamp);
export function primeThumb(strain, canvas, lamp = "studio") { thumbCache.set(strain.id + THUMB_MASTER + lamp, canvas); }
export function budThumb(strain, size = 420, lamp = "studio") {
  const key = strain.id + size + lamp;
  if (thumbCache.has(key)) return thumbCache.get(key);
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d");
  if (size < THUMB_MASTER) {
    let src = budThumb(strain, THUMB_MASTER, lamp);
    // уменьшение в два шага, чтобы не было «лесенки» (Safari игнорирует imageSmoothingQuality)
    if (size * 2 < THUMB_MASTER) {
      const m = document.createElement("canvas");
      m.width = m.height = size * 2;
      const mg = m.getContext("2d"); mg.imageSmoothingQuality = "high";
      mg.drawImage(src, 0, 0, m.width, m.height);
      src = m;
    }
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, 0, 0, size, size);
  } else {
    renderBud(ctx, getModel(strain), { cx: size / 2, cy: size * 0.47, S: size * 0.82, w: size, h: size, lamp, shadow: true });
    if (size === THUMB_MASTER && thumbHooks.onRender) thumbHooks.onRender(strain, c, lamp);
  }
  thumbCache.set(key, c);
  return c;
}

// Маленький «кусочек» шишки для анимации гриндера
export function budChip(strain, size = 80) {
  return budThumb(strain, size);
}
