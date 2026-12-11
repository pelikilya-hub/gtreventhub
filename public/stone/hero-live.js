// Живой фон главной: потолочный вентилятор на рендере магазина GTR крутится.
// Фон остаётся CSS-картинкой (.hero-store::before — свой вариант 1600/900 по медиазапросу); поверх неё —
// маленький canvas 300×170 ровно над вентилятором: та же математика cover/--hero-pos и тот же медленный
// наезд (обёртка .hero-live с анимацией heroKen). Перерисовывается только этот кусок, ~30 кадров/с:
//  1) плашка потолка без лопастей (gtr-store-fan-plate: лопасти убраны, доски и шов восстановлены),
//  2) три лопасти — проекция плоскости вентилятора (эллипс по трём концам лопастей и оси на исходном
//     рендере), размытие движения — среднее из 6 положений за выдержку (градиент — один на лопасть),
//     блик меняется с углом к тёплому свету,
//  3) нижний корпус мотора поверх лопастей (gtr-store-fan-hub).
// Нет canvas, «меньше движения» или картинка не загрузилась — остаётся обычный статичный фон.
import { reducedMotion, on } from "./core.js";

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
const SAMPLES = 6; // при 1.15 об/с и выдержке 0.04 с шести положений хватает на гладкий смаз
const FRAME_MS = 1000 / 30 - 2; // потолочному вентилятору хватает 30 кадров/с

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
  return (assets ||= Promise.all([load(PLATE), load(HUB)]).then(async ([plate, hub]) => {
    try { await Promise.all([plate.decode?.(), hub.decode?.()]); } catch {}
    return { plate, hub };
  }));
}
// "33% 50%" → [0.33, 0.5] (в CSS позиция рендера задана процентами)
function heroPos(host) {
  const v = getComputedStyle(host).getPropertyValue("--hero-pos").trim().split(/\s+/).map((x) => parseFloat(x) / 100);
  return [Number.isFinite(v[0]) ? v[0] : 0.5, Number.isFinite(v[1]) ? v[1] : 0.5];
}

class Fan {
  constructor(host, a) {
    this.host = host; this.a = a;
    // обёртка = слой фона (inset 0, тот же наезд), в ней canvas только над вентилятором
    const w = (this.w = document.createElement("div"));
    w.className = "hero-live"; w.setAttribute("aria-hidden", "true");
    const c = (this.c = document.createElement("canvas"));
    c.width = RW; c.height = RH;
    w.appendChild(c);
    this.g = c.getContext("2d");
    this.off = document.createElement("canvas"); this.off.width = RW; this.off.height = RH;
    this.o = this.off.getContext("2d");
    this.phase = 0.37; // угол в оборотах; начинаем не с исходной позы
    this.frame();
    // наезд Ken Burns: обёртка подхватывает фазу анимации ::before — слой и фон едут вместе
    const kb = host.getAnimations?.({ subtree: true }).find((x) => x.effect?.pseudoElement === "::before");
    host.prepend(w);
    this.place();
    const wa = w.getAnimations?.()[0];
    if (kb && wa && kb.currentTime != null) wa.currentTime = kb.currentTime;
    host.classList.add("is-live");
    this.slide = host.closest(".slide");
    this.vis = true; this.last = 0; this.drawn = 0; this.raf = 0;
    this.io = new IntersectionObserver((es) => { this.vis = es[es.length - 1].isIntersecting; this.kick(); });
    this.io.observe(host);
    this.ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => this.place()) : null;
    this.ro?.observe(host);
    if (this.slide) { this.mo = new MutationObserver(() => this.kick()); this.mo.observe(this.slide, { attributes: true, attributeFilter: ["class"] }); }
    this.onVis = () => this.kick();
    document.addEventListener("visibilitychange", this.onVis);
    this.kick();
  }
  // canvas — над вентилятором на CSS-фоне: cover (масштаб по большей стороне) + сдвиг по --hero-pos
  place() {
    const W = this.host.clientWidth, H = this.host.clientHeight;
    if (!W || !H) return;
    const [px, py] = heroPos(this.host);
    const k = Math.max(W / IW, H / IH), ox = (W - IW * k) * px, oy = (H - IH * k) * py;
    const st = this.c.style;
    st.left = (ox + RX * k).toFixed(2) + "px"; st.top = (oy + RY * k).toFixed(2) + "px";
    st.width = (RW * k).toFixed(2) + "px"; st.height = (RH * k).toFixed(2) + "px";
  }
  live() { return this.vis && !document.hidden && !reducedMotion && (!this.slide || this.slide.classList.contains("is-on")) && this.host.isConnected; }
  kick() {
    if (this.raf || !this.live()) return;
    this.last = 0;
    const step = (t) => {
      if (!this.live()) { this.raf = 0; return; }
      this.raf = requestAnimationFrame(step);
      if (this.last && t - this.last < FRAME_MS) return; // ~30 кадров/с
      const dt = this.last ? Math.min(0.1, (t - this.last) / 1000) : 0;
      this.last = t;
      this.phase = (this.phase + RPS * dt) % 1;
      this.frame();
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
    for (let k = 0; k < 3; k++) {
      const a0 = base + Math.PI - (k * 2 * Math.PI) / 3;
      // градиент и блик — один на лопасть, по середине выдержки (за 16° смаза он почти не меняется);
      // блик: лопасть ловит тёплый свет, когда смотрит вправо-вниз (лампа и витрина)
      const am = a0 - DIR * span * 0.5;
      const lit = Math.pow(Math.max(0, Math.cos(am - 0.5)), 6);
      const [rx, ry] = proj(0.3 * Math.cos(am), 0.3 * Math.sin(am));
      const [tx, ty] = proj(Math.cos(am), Math.sin(am));
      const gr = o.createLinearGradient(rx, ry, tx, ty);
      const l = Math.round(lit * 22);
      gr.addColorStop(0, `rgb(${9 + l},${5 + (l >> 1)},${3 + (l >> 2)})`);
      gr.addColorStop(0.7, `rgb(${17 + l},${10 + (l >> 1)},${6 + (l >> 2)})`);
      gr.addColorStop(1, `rgb(${22 + l},${13 + (l >> 1)},${8 + (l >> 2)})`);
      for (let s = 0; s < SAMPLES; s++) {
        const ang = a0 + DIR * span * (s / (SAMPLES - 1) - 1); // смаз тянется назад по ходу вращения
        o.fillStyle = gr;
        bladePath(o, BLADE, ang); o.fill();
        o.fillStyle = "rgb(14,9,7)";
        bladePath(o, IRON, ang); o.fill();
      }
    }
    o.globalCompositeOperation = "source-over";
    o.globalAlpha = 1;
    g.drawImage(a.plate, 0, 0, RW, RH);
    g.drawImage(this.off, 0, 0);
    g.drawImage(a.hub, HUBX, HUBY);
  }
  destroy() {
    cancelAnimationFrame(this.raf); this.raf = 0;
    this.io?.disconnect(); this.mo?.disconnect(); this.ro?.disconnect();
    document.removeEventListener("visibilitychange", this.onVis);
    this.w.remove(); this.host.classList.remove("is-live");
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
    if (!host.isConnected || host.querySelector(".hero-live")) return;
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
