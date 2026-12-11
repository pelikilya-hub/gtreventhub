// Stone Shop by GTR — the roll stage picks its scene: real-time 3D (roll3d.js, three.js) when the
// device and the recipe allow it, the 2D RollScene otherwise. createRoll() returns one stable
// object with the RollScene API (resize, draw, skip, light, doPuff, canFlick, flickAsh, destroy,
// dprCap, c, t, phase, done, lit…), so app.js, shell.js and builder-x.js keep a single reference
// while the scene inside can change: if the 3D module fails to load, the scene reports a failure,
// the WebGL context is lost or the device turns out too slow, the 2D scene takes over at the same
// timeline moment, on a fresh canvas (a canvas that had a WebGL context can't draw 2D).
import { RollScene } from "../roll.js";
import { on, idle } from "../core.js";
import { want3D, deviceOk, log3d } from "./gate.js";

let mod = null, modP = null;
function load3D() {
  if (mod) return Promise.resolve(mod);
  if (!modP) modP = import("./roll3d.js").then((m) => (mod = m), (e) => { modP = null; throw e; });
  return modP;
}

// the builder opened: fetch the module + three.js and bake the textures/photos while the guest
// picks strains, so the roll starts at once. Only on devices that would actually use 3D.
let warmT = 0;
function prefetch(spec) {
  const d = deviceOk();
  if (!d.ok) { log3d("prefetch skipped:", d.why); return; }
  clearTimeout(warmT);
  warmT = setTimeout(() => idle(() => {
    load3D().then((m) => { log3d("module ready"); return m.prewarm && m.prewarm(spec); }).catch((e) => log3d("prefetch failed", e));
  }, 2500), 400);
}
on("builder:open", (spec) => prefetch(spec));

const now = () => performance.now();

class RollHost {
  constructor(canvas, spec, opts = {}) {
    this.canvas = canvas;
    this.spec = spec;
    this.opts = opts;
    this.inner = null;
    this.mode = "";
    this.dead = false;
    this._dpr = 0;
    this.lastPhase = "";
    this.doneFired = false;
    this.skipReq = false;
    // callbacks are deduped across a scene swap: the caption doesn't blink, the result panel shows once
    this.cb = {
      onPhase: (p) => { if (this.dead || p === this.lastPhase) return; this.lastPhase = p; opts.onPhase && opts.onPhase(p); },
      onDone: () => { if (this.dead || this.doneFired) return; this.doneFired = true; opts.onDone && opts.onDone(); },
      inset: opts.inset,
    };
    const d = want3D(spec);
    this.force = d.force;
    log3d(d.use ? "3D" : "2D", "—", d.why);
    if (!d.use) { this.start2D(0); return; }
    if (mod) { this.start3D(); return; }
    // not prefetched (cold start straight into a roll): wait a moment for the module, else 2D
    const t0 = now();
    const late = setTimeout(() => { if (!this.inner && !this.dead) { log3d("module late → 2D"); this.start2D(0); } }, 1500);
    load3D().then(() => {
      clearTimeout(late);
      if (!this.inner && !this.dead) { log3d("module loaded in", Math.round(now() - t0), "ms"); this.start3D(); }
    }, (e) => {
      clearTimeout(late);
      log3d("import failed → 2D", e);
      if (!this.inner && !this.dead) this.start2D(0);
    });
  }

  // ——— scene lifecycle ———
  freshCanvas() {
    const old = this.canvas;
    const c = old.cloneNode(false);
    c.onclick = old.onclick;
    if (old.parentNode) old.replaceWith(c);
    this.canvas = c;
    return c;
  }
  start3D() {
    let s;
    try {
      const c = this.freshCanvas();
      s = new mod.RollScene3D(c, this.spec, {
        ...this.cb,
        insetBottom: () => this.bottomReserve(),
        onFail: (why) => this.fallback(why),
      });
    } catch (e) {
      log3d("3D constructor failed → 2D", e);
      this.start2D(0);
      return;
    }
    this.inner = s; this.mode = "3d";
    if (this._dpr) { s.dprCap = this._dpr; s.resize(); }
    if (this.skipReq) s.skip();
    this.watch(s);
  }
  start2D(t, st = {}) {
    const c = this.freshCanvas();
    const s = new RollScene(c, this.spec, this.cb);
    this.inner = s; this.mode = "2d";
    if (this._dpr) { s.dprCap = this._dpr; s.resize(); }
    if (st.done) {
      s.t = s.T; s.done = true; s.cueI = s.cues.length;
    } else if (t > 0) {
      s.t = Math.min(t, s.T - 0.02);
      while (s.cueI < s.cues.length && s.cues[s.cueI][0] <= s.t) s.cueI++;
    }
    if (st.lit) {
      s.lit = true;
      if (st.ignited) { s.ignited = true; s.burn = 0.02; s.ashK = 0.16; }
      else s.lightT = 0.4;
    }
    if (this.skipReq && !st.done) s.skip();
  }
  // 3D → 2D at the same moment of the timeline
  fallback(why) {
    if (this.dead || this.mode !== "3d") return;
    const s = this.inner;
    const st = { done: !!s.done, lit: !!s.lit, ignited: !!s.ignited };
    const t = s.ready ? s.t : 0;
    log3d("fallback → 2D at t=" + t.toFixed(2), "(" + why + ")");
    cancelAnimationFrame(this.watchRaf);
    s.silent = true; // keep sounds already playing (pour, rustle): the 2D scene continues the same timeline
    try { s.destroy(); } catch {}
    this.inner = null;
    this.start2D(t, st);
  }
  // runtime check: average frame time over ~1.5 s once the scene runs. > 28 ms → lighter quality;
  // still > 40 ms (or > 60 ms right away) → 2D at the same t. Not while forced (stone.roll3d=1).
  watch(s) {
    let stage = 0, from = 0, last = 0, sum = 0, n = 0;
    const born = now();
    const reset = (t) => { from = t + 200; last = 0; sum = 0; n = 0; };
    const f = (t) => {
      if (this.dead || this.inner !== s) return;
      // photos + shader compile should take well under a second on a capable phone
      if (!s.ready && !this.force && !document.hidden && now() - born > 3500) { this.fallback("slow start"); return; }
      if (s.ready && !s.done && !document.hidden) {
        if (!from) reset(t + 250); // shaders compile on the first frames: don't count them
        else if (t >= from) {
          if (last) { const d = t - last; if (d < 300) { sum += d; n++; } }
          last = t;
          if (t - from > 1500 && n >= 8) {
            const avg = sum / n;
            if (stage === 0 && avg > 60 && !this.force) { log3d("frame " + avg.toFixed(1) + " ms"); this.fallback("too slow"); return; }
            if (stage === 0 && avg > 28) {
              log3d("frame " + avg.toFixed(1) + " ms → quality 0.6");
              s.setQuality && s.setQuality(0.6);
              stage = 1; reset(t);
            } else if (stage === 1 && avg > 40 && !this.force) {
              log3d("frame " + avg.toFixed(1) + " ms at quality 0.6");
              this.fallback("too slow"); return;
            } else { log3d("frame " + avg.toFixed(1) + " ms → keep 3D"); return; }
          }
        }
      } else last = 0;
      this.watchRaf = requestAnimationFrame(f);
    };
    this.watchRaf = requestAnimationFrame(f);
  }
  // bottom strip the 3D framing keeps clear: the skip button while rolling; nothing once the result
  // panel is up (it already takes its own space below / beside the canvas)
  bottomReserve() {
    const st = this.canvas.closest(".stage");
    const res = st && st.querySelector(".result.on");
    if (res) return 8;
    const sk = st && st.querySelector(".skip");
    const cr = this.canvas.getBoundingClientRect();
    if (sk && sk.offsetParent) { const r = sk.getBoundingClientRect(); return Math.max(0, cr.bottom - r.top) + 6; }
    return cr.height * 0.08;
  }

  // ——— RollScene API ———
  get c() { return this.inner ? this.inner.c : this.canvas; }
  get dprCap() { return this.inner ? this.inner.dprCap : this._dpr; }
  set dprCap(v) { this._dpr = v; if (this.inner) this.inner.dprCap = v; }
  get t() { return this.inner ? this.inner.t : 0; }
  get T() { return this.inner ? this.inner.T : 0; }
  get phase() { return this.inner ? this.inner.phase : ""; }
  get done() { return !!(this.inner && this.inner.done); }
  get lit() { return !!(this.inner && this.inner.lit); }
  get ignited() { return !!(this.inner && this.inner.ignited); }
  get puff() { return this.inner ? this.inner.puff : 0; }
  get calm() { return this.inner ? this.inner.calm : false; }
  resize() { this.inner && this.inner.resize(); }
  draw() { this.inner && this.inner.draw(); }
  skip() { if (this.inner) this.inner.skip(); else this.skipReq = true; }
  light() { this.inner && this.inner.light(); }
  doPuff() { this.inner && this.inner.doPuff(); }
  canFlick() { return !!(this.inner && this.inner.canFlick && this.inner.canFlick()); }
  flickAsh() { return !!(this.inner && this.inner.flickAsh && this.inner.flickAsh()); }
  tipPos() { return this.inner && this.inner.tipPos ? this.inner.tipPos() : null; }
  hintPos() { return this.inner && this.inner.hintPos ? this.inner.hintPos() : null; }
  destroy() {
    if (this.dead) return;
    this.dead = true;
    cancelAnimationFrame(this.watchRaf);
    if (this.inner) this.inner.destroy();
  }
}

export function createRoll(canvas, spec, opts) { return new RollHost(canvas, spec, opts); }
