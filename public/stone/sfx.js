// Звуки сцены: синтез на WebAudio, без единого аудиофайла.
// Слушаем roll:cue от RollScene; кнопка звука (значок вкл/выкл) в шапке и на сцене, выбор в localStorage.
import { on, onReady, $ } from "./core.js";
import { ibEl, setPressed } from "./ui.js";

const KEY = "stone.sfx";
const VOL = 0.55;
let muted = localStorage.getItem(KEY) === "0";
let ctx = null, out = null, nbuf = null;
const loops = new Set(); // активные таймеры/источники петель — глушим на skip/stop

// ——— контекст: создаём по первому жесту (iOS иначе молчит) ———
function boot() {
  if (ctx) { if (ctx.state === "suspended") ctx.resume().catch(() => {}); return ctx; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try { ctx = new AC(); } catch { return null; }
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
  out = ctx.createGain();
  out.gain.value = muted ? 0 : VOL;
  out.connect(comp).connect(ctx.destination);
  // 2 секунды белого шума — сырьё почти для всего
  nbuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = nbuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // тихий буфер разблокирует вывод на iOS
  const s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, 22050); s.connect(ctx.destination); s.start(0);
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}
const unlock = () => boot();
for (const ev of ["pointerdown", "touchend", "keydown"]) window.addEventListener(ev, unlock, { capture: true, passive: true });
document.addEventListener("visibilitychange", () => {
  if (!ctx) return;
  if (document.hidden) ctx.suspend().catch(() => {}); else ctx.resume().catch(() => {});
});
const live = () => ctx && !muted && ctx.state === "running";
const rnd = (a, b) => a + Math.random() * (b - a);

// ——— примитивы ———
// шумовой всплеск через фильтр с огибающей; f2 — куда сползает частота
function noise({ at = 0, dur = 0.1, f = 1000, f2, q = 1, type = "bandpass", gain = 0.1, atk = 0.005, curve = 2, dest } = {}) {
  if (!live()) return null;
  const t0 = ctx.currentTime + at;
  const src = ctx.createBufferSource();
  src.buffer = nbuf;
  src.loop = dur > 1.9;
  const fl = ctx.createBiquadFilter();
  fl.type = type; fl.Q.value = q;
  fl.frequency.setValueAtTime(f, t0);
  if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + Math.min(atk, dur * 0.5));
  g.gain.setTargetAtTime(0.0001, t0 + atk, Math.max(0.006, (dur - atk) / (curve * 2)));
  src.connect(fl).connect(g).connect(dest || out);
  src.start(t0, src.loop ? Math.random() * 1.5 : Math.random() * Math.max(0, 1.75 - dur - 0.25));
  src.stop(t0 + dur + 0.25);
  return src;
}
// тон с глиссандо
function tone({ at = 0, dur = 0.2, f = 440, f2, type = "sine", gain = 0.08, atk = 0.004 } = {}) {
  if (!live()) return null;
  const t0 = ctx.currentTime + at;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f, t0);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + atk);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(out);
  o.start(t0); o.stop(t0 + dur + 0.05);
  return o;
}
// повторяем fn каждые ~ms в течение dur секунд; таймер можно прервать
function repeat(dur, ms, fn) {
  const end = performance.now() + dur * 1000;
  let id = 0;
  const step = () => {
    loops.delete(id);
    if (performance.now() > end || !live()) return;
    fn((end - performance.now()) / (dur * 1000));
    id = setTimeout(step, ms * rnd(0.6, 1.4));
    loops.add(id);
  };
  step();
}
function stopLoops() { for (const id of loops) clearTimeout(id); loops.clear(); }

// ——— звуки ———
const S = {
  // перемол: сухой хруст шишек в гриндере
  crunch({ k = 1 }) {
    for (let i = 0; i < 2; i++) noise({ at: i * rnd(0.012, 0.03), dur: rnd(0.03, 0.06), f: rnd(900, 2600), q: 1.4, gain: 0.11 * k });
    if (Math.random() < 0.4) noise({ dur: 0.05, f: 260, type: "lowpass", gain: 0.06 * k });
  },
  drop() { noise({ dur: 0.03, f: rnd(2500, 4000), q: 2, gain: 0.05 }); tone({ dur: 0.05, f: rnd(500, 700), f2: 300, gain: 0.02 }); },
  // металлическая крышка: щелчок + звон
  lid() {
    noise({ dur: 0.12, f: 3800, f2: 2200, q: 3, gain: 0.05 });
    tone({ at: 0.1, dur: 0.18, f: 2350, gain: 0.025 }); tone({ at: 0.1, dur: 0.12, f: 3520, gain: 0.015 });
  },
  lidOpen() { noise({ dur: 0.22, f: 1800, f2: 4200, q: 2, gain: 0.05 }); tone({ at: 0.2, dur: 0.2, f: 2100, gain: 0.02 }); },
  // песок крошки, сыплющейся на бумагу
  pour({ dur = 2.5 }) {
    stopLoops();
    repeat(dur, 22, (left) => {
      const k = Math.min(1, left * 3) * (0.6 + Math.random() * 0.4);
      noise({ dur: rnd(0.008, 0.02), f: rnd(3500, 7500), q: 1.8, type: "bandpass", gain: 0.05 * k });
      if (Math.random() < 0.3) noise({ dur: 0.06, f: 6000, type: "highpass", gain: 0.012 * k });
    });
  },
  pourEnd() { stopLoops(); },
  sprinkle({ dur = 1.2 }) {
    repeat(dur, 70, () => { noise({ dur: 0.015, f: rnd(5000, 8000), q: 3, gain: 0.03 }); if (Math.random() < 0.3) tone({ dur: 0.08, f: rnd(3000, 4200), gain: 0.008 }); });
  },
  // сгиб картонки на крутч
  fold() { noise({ dur: 0.07, f: 2400, q: 0.9, gain: 0.06 }); noise({ at: 0.02, dur: 0.02, f: 5000, q: 2, gain: 0.04 }); },
  tip({ glass }) {
    if (glass) { tone({ dur: 0.35, f: 2900, gain: 0.035 }); tone({ dur: 0.25, f: 4350, gain: 0.018 }); tone({ at: 0.09, dur: 0.2, f: 2900, gain: 0.015 }); }
    else { tone({ dur: 0.07, f: 820, f2: 500, gain: 0.05 }); noise({ dur: 0.03, f: 1800, gain: 0.03 }); }
  },
  // шорох бумаги: россыпь узких всплесков на гуляющей частоте
  rustle({ dur = 1, k = 1 }) {
    repeat(dur, 38, () => {
      noise({ dur: rnd(0.02, 0.07), f: rnd(1600, 5200), q: rnd(0.8, 2.2), gain: rnd(0.025, 0.06) * k });
      if (Math.random() < 0.25) noise({ dur: 0.012, f: rnd(5000, 8000), q: 3, gain: 0.04 * k });
    });
  },
  // влажный лизок: смазанный шум с формантой + причмок
  lick() {
    noise({ dur: 0.42, f: 700, f2: 2100, q: 2.6, gain: 0.05, atk: 0.06, curve: 1.5 });
    noise({ dur: 0.3, f: 300, type: "lowpass", gain: 0.03, atk: 0.05 });
    for (let i = 0; i < 3; i++) tone({ at: 0.12 + i * rnd(0.07, 0.12), dur: 0.025, f: rnd(1500, 2200), f2: 380, gain: 0.03 });
    tone({ at: 0.46, dur: 0.04, f: 1200, f2: 250, gain: 0.04 });
  },
  seal() { noise({ dur: 0.18, f: 1400, f2: 900, q: 0.8, gain: 0.04 }); tone({ dur: 0.08, f: 140, f2: 80, gain: 0.05 }); },
  lift() { noise({ dur: 0.35, f: 380, f2: 1200, q: 1.2, gain: 0.025, atk: 0.12 }); },
  twist({ dur = 0.8 }) { repeat(dur, 45, () => noise({ dur: rnd(0.02, 0.05), f: rnd(3000, 6500), q: 2, gain: 0.04 })); },
  // стук о стол
  tap() { tone({ dur: 0.1, f: 190, f2: 90, gain: 0.09 }); noise({ dur: 0.02, f: 1800, q: 1, gain: 0.05 }); },
  sparkle() { [1568, 2093, 2637, 3136].forEach((f, i) => tone({ at: i * 0.07, dur: 0.6, f, gain: 0.018 })); },
  done() { tone({ dur: 0.5, f: 880, gain: 0.03 }); tone({ at: 0.09, dur: 0.7, f: 1318.5, gain: 0.025 }); },
  // зажигалка: колёсико по кремню, затем вспышка газа
  flint() {
    noise({ dur: 0.05, f: 5200, q: 4, gain: 0.07 });
    noise({ at: 0.004, dur: 0.008, f: 3000, type: "highpass", gain: 0.12 });
    noise({ at: 0.035, dur: 0.006, f: 3500, type: "highpass", gain: 0.08 });
  },
  flame() {
    noise({ dur: 0.5, f: 420, f2: 1100, q: 0.9, gain: 0.08, atk: 0.03, curve: 1.6 });
    noise({ dur: 0.9, f: 260, type: "lowpass", gain: 0.05, atk: 0.06, curve: 1.2 });
  },
  catch() { S.crackle(); noise({ dur: 0.3, f: 900, q: 0.7, gain: 0.03, atk: 0.04 }); },
  crackle() {
    const n = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) noise({ at: i * rnd(0.02, 0.09), dur: rnd(0.004, 0.012), f: rnd(2500, 6000), type: "highpass", gain: rnd(0.04, 0.09) });
  },
  // затяжка: вдох через фильтр + потрескивание уголька
  puff({ dur = 1.1 }) {
    noise({ dur: dur + 0.2, f: 900, f2: 1700, q: 0.8, gain: 0.05, atk: dur * 0.55, curve: 1.2 });
    repeat(dur, 60, () => { if (Math.random() < 0.6) S.crackle(); });
  },
  exhale() { noise({ dur: 1.5, f: 1100, f2: 500, q: 0.6, gain: 0.05, atk: 0.12, curve: 1.3 }); },
  // бонг: бульки — синус с быстрым подъёмом, плюс гул воды и вдох
  bong({ dur = 1.6 }) {
    noise({ dur: dur + 0.2, f: 220, type: "lowpass", gain: 0.06, atk: 0.2, curve: 1.2 });
    noise({ dur: dur + 0.2, f: 800, f2: 1500, q: 0.8, gain: 0.03, atk: dur * 0.6, curve: 1.2 });
    repeat(dur, 40, (left) => {
      const big = Math.random() < 0.3;
      const f = big ? rnd(180, 320) : rnd(380, 900);
      tone({ dur: big ? 0.09 : 0.05, f, f2: f * rnd(2.2, 3.2), gain: (big ? 0.07 : 0.045) * (0.5 + (1 - left) * 0.5) });
    });
  },
  clear({ dur = 0.7 }) {
    noise({ dur, f: 600, f2: 1800, q: 0.9, gain: 0.08, atk: dur * 0.4, curve: 1.4 });
    for (let i = 0; i < 4; i++) tone({ at: i * 0.06, dur: 0.06, f: rnd(300, 600), f2: 1400, gain: 0.04 });
  },
  ash() { tone({ dur: 0.09, f: 210, f2: 120, gain: 0.05 }); for (let i = 0; i < 5; i++) noise({ at: 0.05 + i * rnd(0.03, 0.08), dur: 0.02, f: rnd(2500, 5000), q: 2, gain: 0.025 }); },
  paper() { noise({ dur: 0.25, f: 2600, f2: 1600, q: 0.9, gain: 0.04, atk: 0.04 }); },
  skip() { stopLoops(); },
  stop() { stopLoops(); },
};

on("roll:cue", (c) => {
  const f = S[c && c.name];
  if (!f) return;
  if (c.name === "skip" || c.name === "stop") return f(c);
  if (!live()) return;
  f(c);
});

// ——— кнопки звука: срезанная иконка-переключатель (ui.js), имя — «Звук включён — выключить» / «…выключен — включить» ———
// нажата = звук включён: красная обводка и черта снизу, значок sound-on; имя и title меняет setPressed
function paint() {
  for (const b of document.querySelectorAll(".sfx-tg")) {
    b.classList.toggle("off", muted);
    setPressed(b, !muted);
  }
}
const sfxBtn = (id, cls) => ibEl({ ic: "sound-off", icOn: "sound-on", label: "soundOff", labelOn: "soundOn", pressed: !muted, cls: `${cls} sfx-tg`, id });
function toggle(e) {
  e.stopPropagation();
  muted = !muted;
  localStorage.setItem(KEY, muted ? "0" : "1");
  boot();
  if (out && ctx) out.gain.setTargetAtTime(muted ? 0 : VOL, ctx.currentTime, 0.03);
  if (muted) stopLoops(); else tone({ dur: 0.18, f: 1320, gain: 0.03 });
  paint();
}
function mount() {
  const top = $("header.top"), langBtn = $("#lang");
  if (top && langBtn && !$("#sfxTop")) {
    const b = sfxBtn("sfxTop", "b-ghost");
    b.onclick = toggle;
    langBtn.after(b); // порядок в шапке (и Tab): …язык, звук, корзина
  }
  const st = $("#stage");
  if (st && !$("#sfxStage")) {
    const b = sfxBtn("sfxStage", "b-glass sfx-stage");
    b.onclick = toggle;
    st.insertBefore(b, st.firstChild);
  }
  paint();
}
onReady(mount);
on("lang", paint);
