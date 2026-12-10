// Реализм сцены скрутки: пальцы, ручка, зажигалка и пламя, хлопья пепла,
// искры, «колбасный» флап бумаги и полноценный стеклянный бонг-колба.
// Только рисование на canvas 2D; таймлайн и состояние ведёт RollScene (roll.js).

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;

// ——— пальцы ———
// Палец рисуется один раз в спрайт (кэш по размеру) и тает к основанию —
// будто рука уходит в тень за кадр. Кончик спрайта в (0,0), палец уходит в +y.
// o: {x, y, ang (0 — кончик смотрит вверх, π — вниз), w, len, press 0..1, nail}
const fingerCache = new Map();
function fingerSprite(w, len, dpr, nail) {
  const key = `${Math.round(w)}|${Math.round(len)}|${dpr}|${nail}`;
  let sp = fingerCache.get(key);
  if (sp) return sp;
  const pad = Math.ceil(w * 0.15);
  const c = document.createElement("canvas");
  c.width = Math.ceil((w * 1.2 + pad * 2) * dpr);
  c.height = Math.ceil((len + w * 0.2 + pad * 2) * dpr);
  const g = c.getContext("2d");
  g.scale(dpr, dpr);
  const ox = pad + w * 0.6, oy = pad;
  g.translate(ox, oy);
  fingerPath(g, w, len);
  g.clip();
  // объём: тёмные края, тёплая середина, блик слева
  const sk = g.createLinearGradient(-w * 0.56, 0, w * 0.56, 0);
  sk.addColorStop(0, "#8a523c");
  sk.addColorStop(0.14, "#c98d69");
  sk.addColorStop(0.34, "#f1c6a4");
  sk.addColorStop(0.5, "#eebf9b");
  sk.addColorStop(0.8, "#cf9672");
  sk.addColorStop(1, "#7a4532");
  g.fillStyle = sk;
  g.fillRect(-w, -w, w * 2, len + w * 2);
  // подкожный румянец на подушечке и у сустава
  const rb = g.createRadialGradient(0, w * 0.34, 0, 0, w * 0.34, w * 0.95);
  rb.addColorStop(0, "rgba(238,116,102,0.4)");
  rb.addColorStop(1, "rgba(238,116,102,0)");
  g.fillStyle = rb;
  g.fillRect(-w, -w, w * 2, w * 2.4);
  const kb = g.createRadialGradient(0, w * 1.85, 0, 0, w * 1.85, w * 0.7);
  kb.addColorStop(0, "rgba(214,110,96,0.22)");
  kb.addColorStop(1, "rgba(214,110,96,0)");
  g.fillStyle = kb;
  g.fillRect(-w, w, w * 2, w * 2);
  // верхний мягкий свет от лампы
  const top = g.createLinearGradient(0, 0, 0, w * 1.2);
  top.addColorStop(0, "rgba(255,236,220,0.22)");
  top.addColorStop(1, "rgba(255,236,220,0)");
  g.fillStyle = top;
  g.fillRect(-w, -w, w * 2, w * 2.2);
  // складки сустава
  g.strokeStyle = "rgba(112,58,42,0.3)";
  g.lineWidth = Math.max(0.6, w * 0.032);
  for (const [yy, k] of [[w * 1.8, 0.4], [w * 1.91, 0.26], [w * 3.4, 0.38], [w * 3.5, 0.24]]) {
    if (yy > len) continue;
    g.beginPath(); g.moveTo(-w * k, yy); g.quadraticCurveTo(0, yy + w * 0.09, w * k, yy); g.stroke();
  }
  if (nail) drawNail(g, w);
  // основание тает в прозрачность
  g.globalCompositeOperation = "destination-in";
  const fade = g.createLinearGradient(0, len * 0.42, 0, len);
  fade.addColorStop(0, "rgba(0,0,0,1)");
  fade.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = fade;
  g.fillRect(-w, -pad, w * 2, len + w + pad * 2);
  // мягкая тень — тот же силуэт, размытый один раз (трюк со смещённой тенью работает везде)
  const sh = document.createElement("canvas");
  const spad = Math.ceil(w * 0.9);
  sh.width = Math.ceil((w * 1.2 + spad * 2) * dpr);
  sh.height = Math.ceil((len + spad * 2) * dpr);
  const s2 = sh.getContext("2d");
  s2.scale(dpr, dpr);
  s2.translate(spad + w * 0.6 - 20000, spad);
  s2.shadowColor = "rgba(0,0,0,0.55)";
  s2.shadowBlur = w * 0.75 * dpr;
  s2.shadowOffsetX = 20000 * dpr;
  fingerPath(s2, w, len * 0.92);
  s2.fillStyle = "#000";
  s2.fill();
  s2.setTransform(1, 0, 0, 1, 0, 0);
  s2.shadowColor = "transparent";
  s2.globalCompositeOperation = "destination-in";
  const sf = s2.createLinearGradient(0, (spad + len * 0.35) * dpr, 0, (spad + len) * dpr);
  sf.addColorStop(0, "rgba(0,0,0,1)");
  sf.addColorStop(1, "rgba(0,0,0,0)");
  s2.fillStyle = sf;
  s2.fillRect(0, 0, sh.width, sh.height);
  sp = { c, ox, oy, dpr, sh, sox: spad + w * 0.6, soy: spad };
  if (fingerCache.size > 24) fingerCache.delete(fingerCache.keys().next().value);
  fingerCache.set(key, sp);
  return sp;
}
export function drawFinger(g, o) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const sp = fingerSprite(o.w, o.len, dpr, o.nail !== false);
  const sq = 1 + (o.press || 0) * 0.07;
  // тень падает вниз-вправо в экранных координатах, независимо от поворота пальца
  g.save();
  g.translate(o.x + o.w * 0.1, o.y + o.w * 0.26);
  g.rotate(o.ang || 0);
  g.scale(sq, 1 / sq);
  g.drawImage(sp.sh, -sp.sox, -sp.soy, sp.sh.width / dpr, sp.sh.height / dpr);
  g.restore();
  g.save();
  g.translate(o.x, o.y);
  g.rotate(o.ang || 0);
  g.scale(sq, 1 / sq);
  g.drawImage(sp.c, -sp.ox, -sp.oy, sp.c.width / dpr, sp.c.height / dpr);
  g.restore();
}
// подушечка чуть шире фаланги, к основанию палец снова расширяется
function fingerPath(g, w, len) {
  const h = w / 2;
  g.beginPath();
  g.moveTo(-h * 1.08, len);
  g.bezierCurveTo(-h * 1.04, w * 2.6, -h * 0.94, w * 1.9, -h * 0.95, w * 1.45);
  g.bezierCurveTo(-h * 0.97, w * 1.05, -h * 1.03, w * 0.8, -h, h * 1.05);
  g.ellipse(0, h * 1.05, h, h * 1.05, 0, Math.PI, TAU);
  g.bezierCurveTo(h * 1.03, w * 0.8, h * 0.97, w * 1.05, h * 0.95, w * 1.45);
  g.bezierCurveTo(h * 0.94, w * 1.9, h * 1.04, w * 2.6, h * 1.08, len);
  g.closePath();
}
function drawNail(g, w) {
  const nw = w * 0.58, top = w * 0.15, bot = w * 1.1;
  g.save();
  g.beginPath();
  g.moveTo(-nw / 2, bot);
  g.lineTo(-nw / 2, top + nw / 2);
  g.arc(0, top + nw / 2, nw / 2, Math.PI, 0);
  g.lineTo(nw / 2, bot);
  g.quadraticCurveTo(0, bot - w * 0.17, -nw / 2, bot);
  g.closePath();
  const ng = g.createLinearGradient(-nw / 2, 0, nw / 2, 0);
  ng.addColorStop(0, "#d4968a");
  ng.addColorStop(0.35, "#f7d8ce");
  ng.addColorStop(0.7, "#efc2b5");
  ng.addColorStop(1, "#c4887b");
  g.fillStyle = ng;
  g.fill();
  g.strokeStyle = "rgba(118,58,48,0.35)";
  g.lineWidth = Math.max(0.5, w * 0.028);
  g.stroke();
  g.clip();
  g.fillStyle = "rgba(255,249,242,0.88)"; // свободный край
  g.fillRect(-nw, top - 2, nw * 2, w * 0.15 + 2);
  g.fillStyle = "rgba(255,240,236,0.45)"; // лунка
  g.beginPath(); g.ellipse(0, bot, nw * 0.3, w * 0.15, 0, 0, TAU); g.fill();
  g.fillStyle = "rgba(255,255,255,0.6)"; // глянцевый блик
  g.beginPath(); g.ellipse(-nw * 0.17, top + w * 0.44, nw * 0.08, w * 0.27, 0.04, 0, TAU); g.fill();
  g.restore();
}

// ——— ручка для трамбовки ———
// Кончик в (x,y), ang — куда смотрит кончик; корпус уходит назад.
export function drawPen(g, o) {
  const w = o.w, L = o.len;
  g.save();
  g.translate(o.x, o.y);
  g.rotate(o.ang || 0);
  // тень
  g.save();
  g.shadowColor = "rgba(0,0,0,0.55)"; g.shadowBlur = w * 1.4; g.shadowOffsetY = w * 0.9;
  g.fillStyle = "#0a0b0d";
  g.beginPath(); g.roundRect(-L, -w / 2, L - w * 1.4, w, w * 0.5); g.fill();
  g.restore();
  const cyl = (stops) => { const gr = g.createLinearGradient(0, -w / 2, 0, w / 2); stops.forEach(([p, c]) => gr.addColorStop(p, c)); return gr; };
  // металлический конус
  g.fillStyle = cyl([[0, "#5d5d68"], [0.3, "#f5f5fb"], [0.55, "#a6a6b3"], [1, "#3f3f49"]]);
  g.beginPath(); g.moveTo(0, -w * 0.07); g.lineTo(-w * 1.5, -w * 0.42); g.lineTo(-w * 1.5, w * 0.42); g.lineTo(0, w * 0.07); g.closePath(); g.fill();
  g.fillStyle = "#d8d9e2";
  g.beginPath(); g.arc(0, 0, w * 0.075, 0, TAU); g.fill();
  // резиновый грип с рифлением
  const gx0 = -w * 1.5, gx1 = -w * 4.1;
  g.fillStyle = cyl([[0, "#15151b"], [0.28, "#53535f"], [0.5, "#24242c"], [1, "#09090c"]]);
  g.beginPath(); g.roundRect(gx1, -w * 0.47, gx0 - gx1, w * 0.94, w * 0.22); g.fill();
  g.strokeStyle = "rgba(255,255,255,0.09)"; g.lineWidth = Math.max(0.6, w * 0.07);
  for (let x = gx1 + w * 0.26; x < gx0 - w * 0.1; x += w * 0.27) { g.beginPath(); g.moveTo(x, -w * 0.44); g.lineTo(x, w * 0.44); g.stroke(); }
  // глянцевый корпус (графит GTR) + красное кольцо
  g.fillStyle = cyl([[0, "#070708"], [0.2, "#2b2c31"], [0.3, "#c9cbd0"], [0.38, "#3a3b41"], [0.75, "#141417"], [1, "#040405"]]);
  g.beginPath(); g.roundRect(-L, -w / 2, L + gx1 + w * 0.1, w, [w * 0.5, 0, 0, w * 0.5]); g.fill();
  g.fillStyle = cyl([[0, "#7d1510"], [0.3, "#ffb3ab"], [0.5, "#ff3427"], [1, "#5a0f0b"]]);
  g.fillRect(gx1 - w * 0.55, -w / 2, w * 0.3, w);
  // клип
  g.fillStyle = cyl([[0, "#9a9aa8"], [0.4, "#ffffff"], [1, "#6a6a78"]]);
  g.beginPath(); g.roundRect(-L * 0.93, -w * 0.72, L * 0.36, w * 0.3, w * 0.15); g.fill();
  // надпись
  g.fillStyle = "rgba(255,52,39,0.9)";
  g.font = `800 ${Math.max(6, w * 0.5)}px Unbounded, sans-serif`;
  g.textBaseline = "middle";
  g.fillText("GTR", gx1 - w * 2.6, w * 0.06);
  g.restore();
}

// ——— пламя и зажигалка ———
export function drawFlame(g, x, y, s, t, k = 1, tilt = 0) {
  if (k <= 0) return;
  const fl = 0.86 + 0.14 * Math.sin(t * 31) * Math.sin(t * 17.3);
  const h = s * k * fl, w = s * 0.3 * Math.min(1, k * 1.4);
  const sway = Math.sin(t * 9.2) * w * 0.35 + Math.sin(t * 23) * w * 0.12;
  g.save();
  g.translate(x, y);
  g.rotate(tilt);
  g.globalCompositeOperation = "lighter";
  const gl = g.createRadialGradient(0, -h * 0.45, 0, 0, -h * 0.45, h * 1.2);
  gl.addColorStop(0, `rgba(255,170,60,${0.32 * k})`);
  gl.addColorStop(1, "rgba(255,90,0,0)");
  g.fillStyle = gl;
  g.beginPath(); g.arc(0, -h * 0.45, h * 1.2, 0, TAU); g.fill();
  const path = (sc) => {
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(-w * sc * 1.15, -h * 0.12 * sc, -w * sc * 0.75, -h * 0.66 * sc, sway * sc, -h * sc);
    g.bezierCurveTo(w * sc * 0.75, -h * 0.66 * sc, w * sc * 1.15, -h * 0.12 * sc, 0, 0);
    g.closePath();
  };
  path(1);
  const of = g.createLinearGradient(0, 0, 0, -h);
  of.addColorStop(0, "rgba(255,120,30,0)");
  of.addColorStop(0.14, "rgba(255,150,40,0.85)");
  of.addColorStop(0.6, "rgba(255,205,90,0.75)");
  of.addColorStop(1, "rgba(255,110,20,0)");
  g.fillStyle = of;
  g.fill();
  path(0.6);
  const inf = g.createLinearGradient(0, 0, 0, -h * 0.6);
  inf.addColorStop(0, "rgba(70,130,255,0.95)");
  inf.addColorStop(0.32, "rgba(255,250,225,0.95)");
  inf.addColorStop(1, "rgba(255,230,160,0)");
  g.fillStyle = inf;
  g.fill();
  g.restore();
}
// Зажигалка: сопло в (x,y), s — ширина корпуса
export function drawLighter(g, o) {
  const s = o.s;
  g.save();
  g.translate(o.x, o.y);
  g.rotate(o.ang || 0);
  g.save();
  g.shadowColor = "rgba(0,0,0,0.5)"; g.shadowBlur = s * 0.8; g.shadowOffsetY = s * 0.3;
  g.fillStyle = "#7d1510";
  g.beginPath(); g.roundRect(-s / 2, s * 0.48, s, s * 2.2, s * 0.24); g.fill();
  g.restore();
  // корпус: красный пластик GTR (зажигалка магазина)
  const bd = g.createLinearGradient(-s / 2, 0, s / 2, 0);
  bd.addColorStop(0, "#5a0c08"); bd.addColorStop(0.22, "#ff4a3d"); bd.addColorStop(0.36, "#ffc0b8"); bd.addColorStop(0.5, "#e5231b"); bd.addColorStop(1, "#4a0805");
  g.fillStyle = bd;
  g.beginPath(); g.roundRect(-s / 2, s * 0.48, s, s * 2.2, s * 0.24); g.fill();
  g.fillStyle = "rgba(255,255,255,0.12)";
  g.font = `900 ${s * 0.34}px Unbounded, sans-serif`;
  g.save(); g.translate(s * 0.08, s * 1.6); g.rotate(-Math.PI / 2); g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("GTR", 0, 0); g.restore();
  // металлический колпак с дырочками
  const hd = g.createLinearGradient(-s / 2, 0, s / 2, 0);
  hd.addColorStop(0, "#55555f"); hd.addColorStop(0.3, "#f2f2f8"); hd.addColorStop(0.55, "#9b9ba8"); hd.addColorStop(1, "#3e3e48");
  g.fillStyle = hd;
  g.beginPath(); g.roundRect(-s * 0.47, -s * 0.02, s * 0.94, s * 0.56, [s * 0.14, s * 0.14, s * 0.04, s * 0.04]); g.fill();
  g.fillStyle = "rgba(20,20,26,0.75)";
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) { g.beginPath(); g.arc(-s * 0.22 + i * s * 0.22, s * 0.16 + j * s * 0.2, s * 0.045, 0, TAU); g.fill(); }
  // колёсико кремня
  g.fillStyle = "#2a2a32";
  g.beginPath(); g.roundRect(-s * 0.36, -s * 0.2, s * 0.32, s * 0.24, s * 0.06); g.fill();
  g.strokeStyle = "rgba(255,255,255,0.35)"; g.lineWidth = Math.max(0.5, s * 0.03);
  for (let i = 0; i < 5; i++) { const x = -s * 0.33 + i * s * 0.065; g.beginPath(); g.moveTo(x, -s * 0.18); g.lineTo(x, s * 0.02); g.stroke(); }
  if (o.flame > 0) drawFlame(g, s * 0.16, -s * 0.06, s * 1.55, o.t || 0, o.flame);
  g.restore();
}

// ——— искры уголька ———
export class Sparks {
  constructor() { this.p = []; }
  spawn(x, y, n, power = 1) {
    for (let i = 0; i < n; i++) this.p.push({ x, y, vx: (Math.random() - 0.5) * 70 * power, vy: -(30 + Math.random() * 80) * power, life: 0, max: 0.35 + Math.random() * 0.5, s: 0.8 + Math.random() * 1.4 });
  }
  step(dt) {
    for (const p of this.p) { p.life += dt; p.vy += 140 * dt; p.vx *= 1 - dt * 1.5; p.x += p.vx * dt; p.y += p.vy * dt; }
    this.p = this.p.filter((p) => p.life < p.max);
  }
  draw(g) {
    if (!this.p.length) return;
    g.save();
    g.globalCompositeOperation = "lighter";
    for (const p of this.p) {
      const a = 1 - p.life / p.max;
      g.fillStyle = `rgba(255,${150 + a * 90},${50 + a * 60},${a})`;
      g.beginPath(); g.arc(p.x, p.y, p.s * (0.6 + a * 0.6), 0, TAU); g.fill();
    }
    g.restore();
  }
}

// ——— хлопья пепла ———
export class AshFlakes {
  constructor() { this.p = []; }
  spawn(x, y, n, len = 10, ang = 0) {
    for (let i = 0; i < n; i++) {
      const u = Math.random();
      const pts = [];
      const m = 5 + Math.floor(Math.random() * 3);
      for (let j = 0; j < m; j++) { const a = (j / m) * TAU; pts.push([Math.cos(a) * (0.6 + Math.random() * 0.6), Math.sin(a) * (0.5 + Math.random() * 0.6)]); }
      const sh = 120 + Math.random() * 110;
      this.p.push({
        x: x + Math.cos(ang) * len * u + (Math.random() - 0.5) * 3, y: y + Math.sin(ang) * len * u + (Math.random() - 0.5) * 3,
        vx: (Math.random() - 0.5) * 50, vy: -10 - Math.random() * 40, r: 1.2 + Math.random() * 3.4, rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 9,
        pts, c: `rgb(${sh},${sh},${sh - 6})`, life: 0, landed: -1, ph: Math.random() * TAU,
      });
    }
  }
  step(dt, floor) {
    for (const p of this.p) {
      p.life += dt;
      if (p.landed >= 0) { p.landed += dt; continue; }
      p.vy += 380 * dt * (p.r > 2.6 ? 1 : 0.75);
      p.vx += Math.sin(p.life * 9 + p.ph) * 40 * dt;
      p.vx *= 1 - dt * 1.8; p.vy *= 1 - dt * 0.9;
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      const fl = floor - (p.ph % 1) * 18;
      if (p.y >= fl) { p.y = fl; p.landed = 0; p.vr = 0; }
    }
    this.p = this.p.filter((p) => p.landed < 5);
  }
  draw(g) {
    for (const p of this.p) {
      const a = p.landed < 0 ? 1 : clamp(1 - (p.landed - 3.5) / 1.5, 0, 1);
      g.save();
      g.globalAlpha = a;
      g.translate(p.x, p.y); g.rotate(p.rot);
      g.fillStyle = p.c;
      g.beginPath();
      p.pts.forEach(([x, y], j) => (j ? g.lineTo(x * p.r, y * p.r) : g.moveTo(x * p.r, y * p.r)));
      g.closePath(); g.fill();
      g.strokeStyle = "rgba(40,40,40,0.45)"; g.lineWidth = 0.5; g.stroke();
      g.restore();
    }
  }
}

// ——— бумага во время прокатки ———
// Полосы бумаги «бегут» по цилиндру, пока его катают пальцами.
export function drawSpin(g, x0, cy, G, ang, mix, a = 1) {
  const rAt = (x) => G.r0 + (G.r1 - G.r0) * (x / G.len);
  g.save();
  g.translate(x0, cy);
  g.beginPath(); g.moveTo(0, -G.r0); g.lineTo(G.len, -G.r1); g.lineTo(G.len, G.r1); g.lineTo(0, G.r0); g.closePath();
  g.clip();
  for (let i = 0; i < 9; i++) {
    const ph = ang + (i / 9) * TAU;
    const c = Math.cos(ph);
    if (c < 0.08) continue;
    const s = Math.sin(ph);
    g.strokeStyle = `rgba(0,0,0,${0.12 * c * a})`;
    g.lineWidth = Math.max(0.6, G.k * 0.3);
    g.beginPath(); g.moveTo(G.fl, s * rAt(G.fl)); g.lineTo(G.len, s * G.r1); g.stroke();
    g.strokeStyle = `rgba(255,255,255,${0.14 * c * a})`;
    g.beginPath(); g.moveTo(G.fl, s * rAt(G.fl) - 1); g.lineTo(G.len, s * G.r1 - 1); g.stroke();
  }
  g.restore();
  // открытый торец со смесью
  g.save();
  g.translate(x0 + G.len, cy);
  g.beginPath(); g.ellipse(0, 0, Math.max(1.5, G.r1 * 0.32), G.r1 * 0.96, 0, 0, TAU);
  g.globalAlpha = a;
  if (mix) { g.fillStyle = g.createPattern(mix, "repeat"); g.fill(); }
  g.fillStyle = "rgba(10,6,4,0.35)"; g.fill();
  g.strokeStyle = "rgba(255,255,255,0.35)"; g.lineWidth = 1; g.stroke();
  g.restore();
}

// ——— бонг-колба ———
// Единицы s = h/10, начало — центр дна. Шахта уходит вниз-вправо под 55°.
const DIR = { x: 0.574, y: 0.819 };
const JOINT = { x: -1.223, y: -2.9 };
const SOCK = { x: JOINT.x - DIR.x * 1.16, y: JOINT.y - DIR.y * 1.16 };
const STEM_END = { x: JOINT.x + DIR.x * 2.81, y: JOINT.y + DIR.y * 2.81 };
const BOWL_ANG = -0.611;
const WATER = -1.7;
const NECK_TOP = -9.5;
// полуширина внутренней полости колбы на высоте y
const halfW = (y) => (y <= -3.55 ? 0.65 : 0.95 + 1.3 * clamp((y + 3.55) / 3.1, 0, 1));

export function bongLayout(cx, baseY, h) {
  const s = h / 10;
  const ox = cx + 0.33 * s;
  const W = (x, y) => ({ x: ox + x * s, y: baseY + y * s });
  const ax = -DIR.x, ay = -DIR.y;
  const mouthL = { x: SOCK.x + ax * 0.84, y: SOCK.y + ay * 0.84 };
  return {
    s, ox, baseY, W,
    mouth: W(mouthL.x, mouthL.y), // центр верха чаши
    lip: W(0, NECK_TOP - 0.15), // мундштук
    stemEnd: { x: STEM_END.x, y: STEM_END.y }, // в единицах s
    water: WATER,
    top: baseY + (NECK_TOP - 0.3) * s,
  };
}

function flaskPath(g, s, i = 0) {
  const nw = 0.65 - i, top = NECK_TOP, bw = 2.25 - i, by = -0.45, bot = -i * 1.6, cr = 0.42;
  g.beginPath();
  g.moveTo(-nw * s, top * s);
  g.lineTo(-nw * s, -7.05 * s);
  g.quadraticCurveTo(-(nw - 0.1) * s, -6.8 * s, -nw * s, -6.55 * s);
  g.lineTo(-nw * s, -4.3 * s);
  g.quadraticCurveTo(-nw * s, -3.85 * s, -(nw + 0.3) * s, -3.55 * s);
  g.lineTo(-bw * s, by * s);
  g.quadraticCurveTo(-(bw + 0.04) * s, bot * s, -(bw - cr) * s, bot * s);
  g.lineTo((bw - cr) * s, bot * s);
  g.quadraticCurveTo((bw + 0.04) * s, bot * s, bw * s, by * s);
  g.lineTo((nw + 0.3) * s, -3.55 * s);
  g.quadraticCurveTo(nw * s, -3.85 * s, nw * s, -4.3 * s);
  g.lineTo(nw * s, -6.55 * s);
  g.quadraticCurveTo((nw - 0.1) * s, -6.8 * s, nw * s, -7.05 * s);
  g.lineTo(nw * s, top * s);
  g.closePath();
}
function glassTube(g, s, a, b, hw, tint = 1) {
  const dx = (b.x - a.x) * s, dy = (b.y - a.y) * s, L = Math.hypot(dx, dy);
  g.save();
  g.translate(a.x * s, a.y * s);
  g.rotate(Math.atan2(dy, dx));
  const gr = g.createLinearGradient(0, -hw * s, 0, hw * s);
  gr.addColorStop(0, `rgba(200,245,255,${0.5 * tint})`);
  gr.addColorStop(0.22, `rgba(255,255,255,${0.55 * tint})`);
  gr.addColorStop(0.4, "rgba(170,230,255,0.06)");
  gr.addColorStop(0.8, "rgba(170,230,255,0.14)");
  gr.addColorStop(1, `rgba(200,245,255,${0.55 * tint})`);
  g.fillStyle = gr;
  g.beginPath(); g.roundRect(0, -hw * s, L, hw * 2 * s, hw * s * 0.35); g.fill();
  g.strokeStyle = `rgba(220,250,255,${0.7 * tint})`;
  g.lineWidth = Math.max(1, s * 0.035);
  g.stroke();
  g.restore();
  return L;
}

// o: {x, y (низ), h, mix, fill, burn (0..1), puff, time, smoke:{top,bottom,dens}, bubbles:[{x,y,r}], agit}
export function drawBeakerBong(g, o) {
  const L = bongLayout(o.x, o.y, o.h);
  const s = L.s, t = o.time || 0;
  const agit = o.agit || 0;
  g.save();
  g.translate(L.ox, L.baseY);
  // тень на подносе
  const sh = g.createRadialGradient(0, 0, 0, 0, 0, 2.8 * s);
  sh.addColorStop(0, "rgba(0,0,0,0.5)"); sh.addColorStop(1, "rgba(0,0,0,0)");
  g.save(); g.scale(1, 0.16); g.fillStyle = sh; g.beginPath(); g.arc(0, 0.3 * s / 0.16, 2.8 * s, 0, TAU); g.fill(); g.restore();
  // неоновая подсветка снизу
  const nb = g.createRadialGradient(0, -0.4 * s, 0, 0, -0.4 * s, 2.6 * s);
  nb.addColorStop(0, "rgba(0,229,255,0.16)"); nb.addColorStop(1, "rgba(0,229,255,0)");
  g.fillStyle = nb; g.fillRect(-3 * s, -3 * s, 6 * s, 3.4 * s);

  flaskPath(g, s, 0);
  g.fillStyle = "rgba(170,225,255,0.05)";
  g.fill();
  // ——— всё внутри полости ———
  g.save();
  flaskPath(g, s, 0.07);
  g.clip();
  const back = g.createLinearGradient(-2.3 * s, 0, 2.3 * s, 0);
  back.addColorStop(0, "rgba(0,229,255,0.08)"); back.addColorStop(0.5, "rgba(255,255,255,0)"); back.addColorStop(1, "rgba(139,92,255,0.1)");
  g.fillStyle = back;
  g.fillRect(-3 * s, -10 * s, 6 * s, 10.5 * s);
  const wob = Math.sin(t * 9) * 0.035 * agit;
  const wy = (WATER + wob) * s;
  // шахта над водой
  const tW = (WATER - JOINT.y) / DIR.y;
  const atWater = { x: JOINT.x + DIR.x * tW, y: WATER };
  glassTube(g, s, JOINT, atWater, 0.17);
  // дым в камере: молочный, заполняет снизу вверх и уходит в горлышко
  const sm = o.smoke;
  if (sm && sm.dens > 0.01 && sm.top > sm.bottom) {
    const yB = lerp(WATER, NECK_TOP, sm.bottom) * s, yT = lerp(WATER, NECK_TOP, sm.top) * s;
    const gr = g.createLinearGradient(0, yT, 0, yB);
    gr.addColorStop(0, "rgba(236,236,242,0)");
    gr.addColorStop(Math.min(0.3, (0.7 * s) / Math.max(1, yB - yT)), `rgba(236,236,242,${0.72 * sm.dens})`);
    gr.addColorStop(1, `rgba(228,230,238,${0.82 * sm.dens})`);
    g.fillStyle = gr;
    g.fillRect(-3 * s, yT, 6 * s, yB - yT);
    for (let i = 0; i < 10; i++) {
      const u = (i / 10 + t * 0.06) % 1;
      const y = lerp(yB, yT, u), hw = halfW(y / s);
      const x = Math.sin(t * 0.8 + i * 1.9) * hw * 0.55 * s;
      const r = (0.5 + (i % 3) * 0.25) * s;
      const bg = g.createRadialGradient(x, y, 0, x, y, r);
      bg.addColorStop(0, `rgba(255,255,255,${0.22 * sm.dens})`); bg.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = bg; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    }
  }
  // лёд над айс-пинчем
  if (o.ice !== false) {
    for (const [x, y, sz, a] of [[-0.16, -7.55, 0.62, 0.32], [0.2, -8.15, 0.55, -0.28], [-0.08, -8.7, 0.5, 0.12]]) {
      g.save();
      g.translate(x * s, y * s); g.rotate(a + Math.sin(t * 1.3 + x * 9) * 0.02 * agit);
      const cg = g.createLinearGradient(-sz * s / 2, -sz * s / 2, sz * s / 2, sz * s / 2);
      cg.addColorStop(0, "rgba(255,255,255,0.55)"); cg.addColorStop(0.45, "rgba(200,240,255,0.18)"); cg.addColorStop(1, "rgba(160,220,255,0.38)");
      g.fillStyle = cg;
      g.beginPath(); g.roundRect(-sz * s / 2, -sz * s / 2, sz * s, sz * s, sz * s * 0.18); g.fill();
      g.strokeStyle = "rgba(235,252,255,0.7)"; g.lineWidth = Math.max(0.7, s * 0.025); g.stroke();
      g.fillStyle = "rgba(255,255,255,0.65)";
      g.beginPath(); g.roundRect(-sz * s * 0.36, -sz * s * 0.38, sz * s * 0.16, sz * s * 0.5, sz * s * 0.08); g.fill();
      g.restore();
    }
  }
  // вода
  g.save();
  g.beginPath(); g.rect(-3 * s, wy, 6 * s, 3 * s); g.clip();
  // шахта под водой: преломление сдвигает и чуть увеличивает её
  const ref = { x: 0.14, y: 0 };
  glassTube(g, s, { x: atWater.x + ref.x, y: WATER }, { x: STEM_END.x + ref.x, y: STEM_END.y }, 0.2, 0.8);
  // диффузор: прорези на конце шахты
  g.save();
  g.translate((STEM_END.x + ref.x) * s, STEM_END.y * s);
  g.rotate(Math.atan2(DIR.y, DIR.x));
  g.fillStyle = "rgba(10,30,40,0.55)";
  for (let i = 0; i < 3; i++) g.fillRect(-(0.18 + i * 0.16) * s, -0.2 * s, 0.07 * s, 0.4 * s);
  g.restore();
  const wg = g.createLinearGradient(0, wy, 0, 0);
  wg.addColorStop(0, "rgba(0,229,255,0.2)"); wg.addColorStop(1, "rgba(0,120,180,0.42)");
  g.fillStyle = wg;
  g.fillRect(-3 * s, wy, 6 * s, 3 * s);
  // каустика
  g.strokeStyle = "rgba(210,255,255,0.13)";
  g.lineWidth = Math.max(0.7, s * 0.04);
  for (let i = 0; i < 3; i++) {
    g.beginPath();
    for (let x = -2.2; x <= 2.2; x += 0.2) {
      const y = WATER + 0.35 + i * 0.36 + Math.sin(x * 2.4 + t * (1.4 + i * 0.3) + i) * 0.07;
      x === -2.2 ? g.moveTo(x * s, y * s) : g.lineTo(x * s, y * s);
    }
    g.stroke();
  }
  // пузыри
  for (const b of o.bubbles || []) {
    if (b.y < WATER) continue;
    const r = b.r * s;
    g.fillStyle = "rgba(220,255,255,0.12)";
    g.beginPath(); g.arc(b.x * s, b.y * s, r, 0, TAU); g.fill();
    g.strokeStyle = "rgba(235,255,255,0.75)"; g.lineWidth = Math.max(0.6, r * 0.18); g.stroke();
    g.fillStyle = "rgba(255,255,255,0.85)";
    g.beginPath(); g.arc(b.x * s - r * 0.35, b.y * s - r * 0.35, r * 0.28, 0, TAU); g.fill();
  }
  g.restore();
  // поверхность воды с мениском
  const hwW = (halfW(WATER) - 0.07) * s;
  g.fillStyle = "rgba(150,240,255,0.2)";
  g.beginPath(); g.ellipse(0, wy, hwW, 0.13 * s, 0, 0, TAU); g.fill();
  g.strokeStyle = "rgba(225,255,255,0.7)"; g.lineWidth = Math.max(0.8, s * 0.035);
  g.beginPath(); g.ellipse(0, wy, hwW, 0.13 * s, 0, Math.PI, TAU); g.stroke();
  g.strokeStyle = "rgba(225,255,255,0.3)";
  g.beginPath(); g.ellipse(0, wy, hwW, 0.13 * s, 0, 0, Math.PI); g.stroke();
  g.restore(); // конец клипа полости

  // толстое дно
  g.save();
  flaskPath(g, s, 0); g.clip();
  const bg = g.createLinearGradient(0, -0.35 * s, 0, 0);
  bg.addColorStop(0, "rgba(180,240,255,0.08)"); bg.addColorStop(0.5, "rgba(190,240,255,0.3)"); bg.addColorStop(1, "rgba(120,210,255,0.45)");
  g.fillStyle = bg; g.fillRect(-3 * s, -0.35 * s, 6 * s, 0.4 * s);
  // блики стекла
  const streak = (x0, y0, x1, y1, w, a) => {
    g.strokeStyle = `rgba(255,255,255,${a})`; g.lineWidth = w * s; g.lineCap = "round";
    g.beginPath(); g.moveTo(x0 * s, y0 * s); g.lineTo(x1 * s, y1 * s); g.stroke();
  };
  streak(-0.4, -9.2, -0.4, -7.3, 0.11, 0.42);
  streak(-0.4, -6.3, -0.4, -4.6, 0.11, 0.36);
  streak(0.46, -9.1, 0.46, -4.8, 0.04, 0.3);
  streak(-1.05, -3.2, -1.85, -1.05, 0.13, 0.3);
  streak(-1.95, -0.75, -2.0, -0.62, 0.1, 0.25);
  streak(1.25, -2.4, 1.72, -1.15, 0.06, 0.2);
  g.restore();
  // контур и толщина стенки
  flaskPath(g, s, 0);
  g.strokeStyle = "rgba(205,245,255,0.85)"; g.lineWidth = Math.max(1.4, s * 0.06); g.stroke();
  flaskPath(g, s, 0.07);
  g.strokeStyle = "rgba(205,245,255,0.25)"; g.lineWidth = Math.max(0.7, s * 0.025); g.stroke();
  // айс-пинч: стеклянные шипы
  g.fillStyle = "rgba(220,250,255,0.55)";
  for (const x of [-0.52, 0.52]) { g.beginPath(); g.arc(x * s, -6.8 * s, 0.11 * s, 0, TAU); g.fill(); }
  g.beginPath(); g.arc(0, -6.78 * s, 0.09 * s, 0, TAU); g.fill();
  // мундштук
  g.fillStyle = "rgba(210,248,255,0.22)";
  g.beginPath(); g.ellipse(0, NECK_TOP * s, 0.74 * s, 0.17 * s, 0, 0, TAU); g.fill();
  g.strokeStyle = "rgba(225,252,255,0.9)"; g.lineWidth = Math.max(1.2, s * 0.06); g.stroke();
  // неоновое лого
  g.save();
  g.font = `900 ${0.4 * s}px Unbounded, sans-serif`;
  g.textAlign = "center"; g.textBaseline = "middle";
  g.shadowColor = "rgba(255,52,39,0.9)"; g.shadowBlur = s * 0.35;
  g.fillStyle = "rgba(255,52,39,0.9)";
  g.fillText("GTR", 0, -5.35 * s);
  g.shadowBlur = 0;
  g.strokeStyle = "rgba(255,52,39,0.6)"; g.lineWidth = Math.max(0.6, s * 0.03);
  g.beginPath(); g.arc(0, -5.95 * s, 0.17 * s, 0, TAU); g.stroke();
  g.restore();

  // ——— внешняя часть: гнездо, шахта, чаша ———
  glassTube(g, s, SOCK, JOINT, 0.17);
  // утолщение-шлиф в стенке
  g.save();
  g.translate(JOINT.x * s, JOINT.y * s); g.rotate(Math.atan2(DIR.y, DIR.x));
  g.fillStyle = "rgba(200,245,255,0.25)";
  g.beginPath(); g.roundRect(-0.55 * s, -0.27 * s, 0.75 * s, 0.54 * s, 0.12 * s); g.fill();
  g.strokeStyle = "rgba(220,250,255,0.75)"; g.lineWidth = Math.max(1, s * 0.035); g.stroke();
  g.restore();
  drawBongBowl(g, s, o, t);
  g.restore();
  return L;
}

function drawBongBowl(g, s, o, t) {
  g.save();
  g.translate(SOCK.x * s, SOCK.y * s);
  g.rotate(BOWL_ANG);
  const top = -0.84 * s, rx = 0.6 * s, ry = 0.18 * s;
  // ножка-шлиф в гнездо
  const sg = g.createLinearGradient(-0.15 * s, 0, 0.15 * s, 0);
  sg.addColorStop(0, "rgba(200,245,255,0.5)"); sg.addColorStop(0.3, "rgba(255,255,255,0.6)"); sg.addColorStop(1, "rgba(170,230,255,0.3)");
  g.fillStyle = sg;
  g.beginPath(); g.roundRect(-0.15 * s, -0.1 * s, 0.3 * s, 0.6 * s, 0.05 * s); g.fill();
  // задняя кромка
  g.strokeStyle = "rgba(220,250,255,0.5)"; g.lineWidth = Math.max(1, s * 0.04);
  g.beginPath(); g.ellipse(0, top, rx, ry, 0, Math.PI, TAU); g.stroke();
  // смесь горкой
  const fill = o.fill || 0;
  if (fill > 0 && o.mix) {
    const pat = g.createPattern(o.mix, "repeat");
    g.save();
    g.beginPath();
    g.ellipse(0, top, rx * 0.94, ry * 0.9, 0, 0, Math.PI);
    g.quadraticCurveTo(0, top - 0.95 * s * fill, rx * 0.94, top);
    g.closePath();
    g.fillStyle = pat; g.fill();
    const sh = g.createLinearGradient(-rx, top - 0.5 * s, rx, top + ry);
    sh.addColorStop(0, "rgba(255,255,230,0.22)"); sh.addColorStop(0.5, "rgba(0,0,0,0)"); sh.addColorStop(1, "rgba(0,0,0,0.4)");
    g.fillStyle = sh; g.fill();
    g.clip();
    // иней трихом
    for (let i = 0; i < 26; i++) {
      const a = (i * 2.399) % TAU, d = ((i * 0.618) % 1);
      g.fillStyle = "rgba(245,245,235,0.55)";
      g.fillRect(Math.cos(a) * d * rx * 0.85, top - 0.35 * s * fill * (1 - d) + Math.sin(a) * d * ry, 1, 1);
    }
    // уголёк
    const burn = o.burn || 0;
    if (burn > 0) {
      g.fillStyle = `rgba(25,14,8,${0.55 * burn})`;
      g.beginPath(); g.ellipse(0, top - 0.38 * s * fill, rx * 0.6, ry * 1.4, 0, 0, TAU); g.fill();
      g.globalCompositeOperation = "lighter";
      const fl = 0.7 + 0.3 * Math.sin(t * 12) * Math.sin(t * 7.1) + (o.puff || 0) * 0.7;
      const eg = g.createRadialGradient(0, top - 0.4 * s * fill, 0, 0, top - 0.4 * s * fill, rx * 1.1);
      eg.addColorStop(0, `rgba(255,210,100,${0.85 * fl * burn})`); eg.addColorStop(0.35, `rgba(255,80,10,${0.55 * fl * burn})`); eg.addColorStop(1, "rgba(255,30,0,0)");
      g.fillStyle = eg; g.fillRect(-rx * 1.2, top - s, rx * 2.4, s * 1.2);
    }
    g.restore();
  }
  // стеклянная воронка
  g.beginPath();
  g.moveTo(-rx, top);
  g.quadraticCurveTo(-rx * 0.82, -0.18 * s, -0.17 * s, -0.04 * s);
  g.lineTo(0.17 * s, -0.04 * s);
  g.quadraticCurveTo(rx * 0.82, -0.18 * s, rx, top);
  g.ellipse(0, top, rx, ry, 0, 0, Math.PI);
  g.closePath();
  const bg = g.createLinearGradient(-rx, 0, rx, 0);
  bg.addColorStop(0, "rgba(120,220,255,0.35)"); bg.addColorStop(0.24, "rgba(255,255,255,0.55)"); bg.addColorStop(0.42, "rgba(150,230,255,0.1)"); bg.addColorStop(1, "rgba(90,200,255,0.35)");
  g.fillStyle = bg; g.fill();
  g.strokeStyle = "rgba(220,250,255,0.85)"; g.lineWidth = Math.max(1, s * 0.045); g.stroke();
  // ручка-шарик
  g.fillStyle = "rgba(200,245,255,0.35)";
  g.beginPath(); g.arc(rx * 1.02, -0.45 * s, 0.13 * s, 0, TAU); g.fill();
  g.strokeStyle = "rgba(225,252,255,0.8)"; g.lineWidth = Math.max(0.8, s * 0.03); g.stroke();
  // передняя кромка
  g.strokeStyle = "rgba(230,252,255,0.95)"; g.lineWidth = Math.max(1.2, s * 0.05);
  g.beginPath(); g.ellipse(0, top, rx, ry, 0, 0, Math.PI); g.stroke();
  g.restore();
}
