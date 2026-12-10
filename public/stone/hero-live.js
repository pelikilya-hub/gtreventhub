// Живой фон главной: потолочный вентилятор на рендере магазина GTR крутится.
// Слой — canvas поверх .hero-store с той же картинкой, тем же cover/позицией (object-fit/position)
// и тем же медленным наездом; каждый кадр перерисовывается только кусок с вентилятором:
//  1) плашка потолка без лопастей (gtr-store-fan-plate: лопасти убраны, доски и шов восстановлены),
//  2) три лопасти — проекция плоскости вентилятора (эллипс по трём концам лопастей и оси на исходном
//     рендере), размытие движения — среднее из 12 положений за выдержку,
//     блик меняется с углом к тёплому свету,
//  3) нижний корпус мотора поверх лопастей (gtr-store-fan-hub).
// Нет canvas, «меньше движения» или картинка не загрузилась — остаётся обычный статичный фон.
import { reducedMotion, on } from "./core.js";

const IMG = "/stone/img/gtr-store-1600.webp";
const PLATE = "/stone/img/gtr-store-fan-plate.webp";
const HUB = "/stone/img/gtr-store-fan-hub.webp";
const IW = 1600, IH = 897; // размер рендера
const RX = 340, RY = 0, RW = 300, RH = 170; // кусок с вентилятором (координаты рендера)
const HUBX = 124, HUBY = 95; // где лежит спрайт корпуса внутри куска
// плоскость вентилятора → кусок рендера: ось на центре корпуса, матрица подобрана МНК по трём концам
// лопастей исходного рендера (вентилятор далеко — перспектива тут почти аффинная; полуоси 131 × 37 px)
const C = [152.25, 102];
const M = [124.75, -39.694, 17.083, 33.92];
const RPS = 1.15; // оборотов в секунду: тихая скорость потолочного вентилятора
const DIR = -1; // против часовой, если смотреть снизу (летний режим)
const SHUTTER = 0.04; // «выдержка», с: ширина смаза
const SAMPLES = 12;

const proj = (x, y) => [C[0] + M[0] * x + M[1] * y, C[1] + M[2] * x + M[3] * y];

// контур лопасти в плоскости вентилятора (вдоль +x): лопасть-весло со скруглённым концом
const BLADE = (() => {
  const r0 = 0.22, r1 = 1, w0 = 0.21, w1 = 0.26, c = 0.08, pts = [];
  pts.push([r0, -w0 / 2]);
  for (let i = 1; i <= 6; i++) { const t = i / 6; pts.push([r0 + (r1 - c - r0) * t, -(w0 + (w1 - w0) * t) / 2]); }
  for (let i = 1; i <= 6; i++) { const a = -Math.PI / 2 + (Math.PI / 2) * (i / 6); pts.push([r1 - c + c * Math.cos(a), -w1 / 2 + c + c * Math.sin(a) * 1]); }
  pts.push([r1, w1 / 2 - c]);
  for (let i = 1; i <= 6; i++) { const a = (Math.PI / 2) * (i / 6); pts.push([r1 - c + c * Math.cos(a), w1 / 2 - c + c * Math.sin(a)]); }
  for (let i = 1; i <= 6; i++) { const t = 1 - i / 6; pts.push([r0 + (r1 - c - r0) * t, (w0 + (w1 - w0) * t) / 2]); }
  return pts;
})();
// кронштейн лопасти: тёмная металлическая планка от корпуса
const IRON = [[0.12, -0.035], [0.33, -0.045], [0.33, 0.045], [0.12, 0.035]];

function bladePath(g, pts, ang) {
  const ca = Math.cos(ang), sa = Math.sin(ang);
  g.beginPath();
  pts.forEach(([x, y], i) => {
    const [u, v] = proj(x * ca - y * sa, x * sa + y * ca);
    if (i) g.lineTo(u, v); else g.moveTo(u, v);
  });
  g.closePath();
}

function load(src) {
  return new Promise((res, rej) => { const i = new Image(); i.decoding = "async"; i.onload = () => res(i); i.onerror = rej; i.src = src; });
}

let assets = null;
function getAssets() {
  return (assets ||= Promise.all([load(IMG), load(PLATE), load(HUB)]).then(async ([img, plate, hub]) => {
    try { await Promise.all([img.decode?.(), plate.decode?.(), hub.decode?.()]); } catch {}
    return { img, plate, hub };
  }));
}

class Fan {
  constructor(host, a) {
    this.host = host; this.a = a;
    const c = (this.c = document.createElement("canvas"));
    c.className = "hero-live"; c.width = IW; c.height = IH; c.setAttribute("aria-hidden", "true");
    this.g = c.getContext("2d");
    this.off = document.createElement("canvas"); this.off.width = RW; this.off.height = RH;
    this.o = this.off.getContext("2d");
    this.g.drawImage(a.img, 0, 0, IW, IH);
    this.phase = 0.37; // угол в оборотах; начинаем не с исходной позы
    this.frame(0);
    // наезд Ken Burns: canvas подхватывает фазу анимации ::before, чтобы подмена слоя была без скачка
    const kb = host.getAnimations?.({ subtree: true }).find((x) => x.effect?.pseudoElement === "::before");
    host.prepend(c);
    const ca = c.getAnimations?.()[0];
    if (kb && ca && kb.currentTime != null) ca.currentTime = kb.currentTime;
    host.classList.add("is-live");
    this.slide = host.closest(".slide");
    this.vis = true; this.last = 0; this.raf = 0;
    this.io = new IntersectionObserver((es) => { this.vis = es[es.length - 1].isIntersecting; this.kick(); });
    this.io.observe(host);
    if (this.slide) { this.mo = new MutationObserver(() => this.kick()); this.mo.observe(this.slide, { attributes: true, attributeFilter: ["class"] }); }
    this.onVis = () => this.kick();
    document.addEventListener("visibilitychange", this.onVis);
    this.kick();
  }
  live() { return this.vis && !document.hidden && !reducedMotion && (!this.slide || this.slide.classList.contains("is-on")) && this.host.isConnected; }
  kick() {
    if (this.raf || !this.live()) return;
    this.last = 0;
    const step = (t) => {
      if (!this.live()) { this.raf = 0; return; }
      const dt = this.last ? Math.min(0.05, (t - this.last) / 1000) : 0;
      this.last = t;
      this.phase = (this.phase + RPS * dt) % 1;
      this.frame(dt);
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }
  frame() {
    const { g, o, a } = this;
    o.setTransform(1, 0, 0, 1, 0, 0);
    o.globalCompositeOperation = "source-over";
    o.globalAlpha = 1;
    o.clearRect(0, 0, RW, RH);
    // лопасти: среднее положений за выдержку (premultiplied, 'lighter' + alpha 1/K = честное среднее)
    o.globalCompositeOperation = "lighter";
    o.globalAlpha = 1 / SAMPLES;
    const span = RPS * SHUTTER * Math.PI * 2;
    const base = DIR * this.phase * Math.PI * 2;
    for (let s = 0; s < SAMPLES; s++) {
      const off = DIR * span * (s / (SAMPLES - 1) - 1); // смаз тянется назад по ходу вращения
      for (let k = 0; k < 3; k++) {
        const ang = base + off + Math.PI + (k * 2 * Math.PI) / 3 * -1;
        // блик: лопасть ловит тёплый свет, когда смотрит вправо-вниз (лампа и витрина)
        const lit = Math.pow(Math.max(0, Math.cos(ang - 0.5)), 6);
        const [rx, ry] = proj(0.3 * Math.cos(ang), 0.3 * Math.sin(ang));
        const [tx, ty] = proj(Math.cos(ang), Math.sin(ang));
        const gr = o.createLinearGradient(rx, ry, tx, ty);
        const l = Math.round(lit * 22);
        gr.addColorStop(0, `rgb(${9 + l},${5 + (l >> 1)},${3 + (l >> 2)})`);
        gr.addColorStop(0.7, `rgb(${17 + l},${10 + (l >> 1)},${6 + (l >> 2)})`);
        gr.addColorStop(1, `rgb(${22 + l},${13 + (l >> 1)},${8 + (l >> 2)})`);
        o.fillStyle = gr;
        bladePath(o, BLADE, ang); o.fill();
        o.fillStyle = "rgb(14,9,7)";
        bladePath(o, IRON, ang); o.fill();
      }
    }
    o.globalCompositeOperation = "source-over";
    o.globalAlpha = 1;
    g.drawImage(a.plate, RX, RY, RW, RH);
    g.drawImage(this.off, RX, RY);
    g.drawImage(a.hub, RX + HUBX, RY + HUBY);
  }
  destroy() {
    cancelAnimationFrame(this.raf); this.raf = 0;
    this.io?.disconnect(); this.mo?.disconnect();
    document.removeEventListener("visibilitychange", this.onVis);
    this.c.remove(); this.host.classList.remove("is-live");
  }
}

let fan = null;
async function attach() {
  if (reducedMotion) { fan?.destroy(); fan = null; return; }
  const host = document.querySelector(".hero-store");
  if (!host || (fan && fan.host === host && host.isConnected)) return;
  fan?.destroy(); fan = null;
  try {
    const t = document.createElement("canvas").getContext("2d");
    if (!t) return;
    const a = await getAssets();
    if (!host.isConnected || host.querySelector("canvas.hero-live")) return;
    fan = new Fan(host, a);
  } catch { /* нет картинки — остаётся статичный фон */ }
}

function boot() {
  const root = document.getElementById("slides") || document.body;
  new MutationObserver(() => attach()).observe(root, { childList: true, subtree: true });
  on("motion", () => attach());
  attach();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
