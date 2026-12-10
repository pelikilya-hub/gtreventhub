// Конструктор+: рецепты бармена, «Мои рецепты», ❤️ сохранение, 📸 карточка-постер 1080×1350, стряхивание пепла
import { T, lang, on, onReady, extendLang, api, $, el, baht, toast, buzz, fmtG, strainById } from "./core.js";
import { METHODS, SIZES, PAPERS, WRAPS, FILTERS, ADDONS, TOPPINGS, ROLL_FEE } from "./data.js";
import { drawPreview, drawJoint, jointGeom, sizeOf, mixTexture, Smoke } from "./roll.js";
import { drawBeakerBong } from "./rollfx.js";

const RKEY = "stone.recipes";
const PLANETS = ["🌍", "🌙", "🔴", "🪐", "🌌"];

extendLang({
  ru: {
    bxPresets: "Рецепты бармена", bxPresetsS: "Тап — соберём за вас и сразу покажем сводку",
    bxMine: "Мои рецепты", bxMineS: "Сохранённые сборки — открыть и докрутить",
    bxCard: "Карточка", bxSave: "Сохранить рецепт", bxSaved: "В моих рецептах",
    bxSavedT: "Рецепт сохранён — ищите в «Мои рецепты» ❤️", bxUnsavedT: "Убрали из «Мои рецептов»",
    bxDel: "Удалить", bxDelT: "Рецепт удалён", bxAsh: "Стряхнуть пепел",
    bxShare: "Поделиться", bxDl: "Скачать PNG", bxRender: "Рисуем карточку…", bxDlT: "Карточка сохранена 📸",
    bxSig: "ФИРМЕННАЯ СКРУТКА", bxAlt: "ВЫСОТА", bxThc: "ТГК", bxW: "ВЕС", bxMg: "мг", bxFoot: "KOH PHANGAN · ТАЙЛАНД",
    bxOpen: "Открыть", bxClose: "Закрыть",
  },
  en: {
    bxPresets: "Bartender's recipes", bxPresetsS: "Tap — we build it for you and jump to the recap",
    bxMine: "My recipes", bxMineS: "Saved builds — reopen and tweak",
    bxCard: "Card", bxSave: "Save recipe", bxSaved: "In my recipes",
    bxSavedT: "Recipe saved — find it in My recipes ❤️", bxUnsavedT: "Removed from My recipes",
    bxDel: "Delete", bxDelT: "Recipe deleted", bxAsh: "Tap off the ash",
    bxShare: "Share", bxDl: "Download PNG", bxRender: "Rendering the card…", bxDlT: "Card saved 📸",
    bxSig: "SIGNATURE ROLL", bxAlt: "ALTITUDE", bxThc: "THC", bxW: "WEIGHT", bxMg: "mg", bxFoot: "KOH PHANGAN · THAILAND",
    bxOpen: "Open", bxClose: "Close",
  },
});

// ——— рецепты бармена ———
const PRESETS = [
  {
    id: "fullmoon", name: "Full Moon Cone", c: ["#8b5cff", "#c6ff3d"],
    d: { ru: "Гелато + лимонный хейз, стеклянный типс, киф, UV и золото", en: "Gelato + lemon haze, glass tip, kief, UV glow & gold" },
    spec: { strains: [{ id: "gelato-41", g: 0.6 }, { id: "super-lemon-haze", g: 0.4 }], method: "cone", paper: "glass", filter: "glass", addons: ["kief"], toppings: ["uv", "gold"] },
  },
  {
    id: "sunset", name: "Sunset Spliff", c: ["#ff8a3d", "#ff3fa4"],
    d: { ru: "Пханган-манго и тай-стик с табаком, манговая бумага, терпены", en: "Phangan mango & Thai stick with tobacco, mango paper, terps" },
    spec: { strains: [{ id: "phangan-mango", g: 0.5 }, { id: "thai-stick", g: 0.3 }], method: "spliff", tobacco: 40, paper: "mango", filter: "crutch", addons: ["terp"], toppings: [] },
  },
  {
    id: "hammock", name: "Hammock Blunt", c: ["#5b3dff", "#3dd6ff"],
    d: { ru: "Northern Lights + Purple Punch в листе, гашиш, лаванда, глазурь", en: "Northern Lights + Purple Punch in a leaf, hash, lavender, glaze" },
    spec: { strains: [{ id: "northern-lights", g: 1.0 }, { id: "purple-punch", g: 0.8 }], method: "blunt", paper: "leaf", filter: "wood", addons: ["hash", "lavender"], toppings: ["glaze"] },
  },
  {
    id: "goldrush", name: "Gold Rush Cannon", c: ["#ffd166", "#ff8a3d"],
    d: { ru: "Пушка на 2,8 г: золотая бумага, розин и киф, твакс и золото", en: "2.8 g cannon: gold paper, rosin & kief, twax & gold flakes" },
    spec: { strains: [{ id: "wedding-cake", g: 1.2 }, { id: "og-kush", g: 0.8 }, { id: "runtz", g: 0.6 }], method: "cone", size: "cannon", sizeAuto: false, paper: "gold", filter: "glass", addons: ["rosin", "kief"], toppings: ["twax", "gold"] },
  },
  {
    id: "rainbow", name: "Rainbow Bong", c: ["#3dffb0", "#ff3fa4"],
    d: { ru: "Zkittlez + Runtz, киф и мята в ледяной колбе", en: "Zkittlez + Runtz, kief & mint in an iced beaker" },
    spec: { strains: [{ id: "zkittlez", g: 0.5 }, { id: "runtz", g: 0.3 }], method: "bong", addons: ["kief", "mint"] },
  },
];

// ——— расчёт как в app.js, но для любой спецификации ———
const DEF = () => ({ strains: [], method: "cone", size: "ks", sizeAuto: true, paper: "hemp", filter: "crutch", addons: [], toppings: [], tobacco: 30 });
const clone = (o) => JSON.parse(JSON.stringify(o));
function full(s) {
  const sp = { ...DEF(), ...clone(s) };
  const c = calc(sp);
  if (sp.sizeAuto && sp.method !== "bong") sp.size = (SIZES.find((x) => x.cap >= c.fill) || SIZES[SIZES.length - 1]).id;
  return sp;
}
function calc(sp) {
  const bong = sp.method === "bong";
  const weed = sp.strains.reduce((a, s) => a + s.g, 0);
  const extra = sp.addons.reduce((a, id) => a + (ADDONS.find((x) => x.id === id)?.g || 0), 0);
  const tob = sp.method === "spliff" ? (weed * sp.tobacco) / (100 - sp.tobacco) : 0;
  let p = ROLL_FEE + (METHODS.find((x) => x.id === sp.method)?.price || 0);
  let mg = 0;
  for (const s of sp.strains) { const st = strainById(s.id); p += (st?.price || 0) * s.g; mg += s.g * (st?.thc || 0) * 10; }
  for (const id of sp.addons) { const a = ADDONS.find((x) => x.id === id); if (a) { p += a.price; mg += a.g * a.thc * 10; } }
  if (!bong) {
    p += SIZES.find((x) => x.id === sp.size)?.price || 0;
    p += ((sp.method === "blunt" ? WRAPS : PAPERS).find((x) => x.id === sp.paper)?.price) || 0;
    p += FILTERS.find((x) => x.id === sp.filter)?.price || 0;
    for (const id of sp.toppings) { const t = TOPPINGS.find((x) => x.id === id); if (t) { p += t.price; mg += (t.thc || 0) * 10; } }
  }
  const lv = mg < 90 ? 0 : mg < 170 ? 1 : mg < 280 ? 2 : mg < 420 ? 3 : 4;
  return { fill: weed + extra + tob, price: p, mg, lv };
}
const valid = (s) => s.strains.every((x) => strainById(x.id));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ——— хранилище «Мои рецепты» ———
const load = () => { try { const a = JSON.parse(localStorage.getItem(RKEY) || "[]"); return Array.isArray(a) ? a.filter((r) => r && r.spec && Array.isArray(r.spec.strains)) : []; } catch { return []; } };
const store = (a) => { localStorage.setItem(RKEY, JSON.stringify(a.slice(0, 24))); wrapKey = ""; };
const sig = (sp) => { const s = full(sp); return JSON.stringify([s.strains, s.method, s.size, s.paper, s.filter, [...s.addons].sort(), [...s.toppings].sort(), s.method === "spliff" ? s.tobacco : 0]); };
const findSaved = (sp) => { const k = sig(sp); return load().find((r) => sig(r.spec) === k); };

// ——— витрина на шаге 1 ———
let wrapNode = null, wrapKey = "";
function cardHTML(kind, id, name, desc, sp, c, del) {
  const m = calc(sp);
  return `<div class="bx-card" role="button" tabindex="0" data-k="${kind}" data-id="${esc(id)}" style="--c1:${c[0]};--c2:${c[1]}">
    <canvas class="bx-cv" aria-hidden="true"></canvas>
    <span class="bx-alt">${PLANETS[m.lv]} ${esc(T("lvl")[m.lv])}</span>
    <b class="bx-nm">${esc(name)}</b>
    <small class="bx-ds">${esc(desc)}</small>
    <span class="bx-ft"><b>${baht(m.price)}</b><i>${fmtG(m.fill)} ${T("grams")} · ${Math.round(m.mg)} ${T("bxMg")}</i></span>
    ${del ? `<button class="bx-del" type="button" aria-label="${esc(T("bxDel"))}" title="${esc(T("bxDel"))}">×</button>` : ""}
  </div>`;
}
function buildWrap() {
  const mine = load();
  const w = el("div", { class: "bx-wrap" });
  const pres = PRESETS.filter((p) => valid(p.spec));
  let html = `<section class="bx-sec"><div class="bx-h"><b>🍸 ${T("bxPresets")}</b><small>${T("bxPresetsS")}</small></div>
    <div class="bx-rail">${pres.map((p) => cardHTML("p", p.id, p.name, p.d[lang] || p.d.ru, full(p.spec), p.c)).join("")}</div></section>`;
  if (mine.length) {
    const cols = [["#ff3fa4", "#8b5cff"], ["#c6ff3d", "#3dd6ff"], ["#ffd166", "#ff3fa4"]];
    html += `<section class="bx-sec"><div class="bx-h"><b>❤️ ${T("bxMine")}</b><small>${T("bxMineS")}</small></div>
      <div class="bx-rail">${mine.map((r, i) => {
        const sp = full(r.spec);
        const desc = sp.strains.map((s) => strainById(s.id)?.name).filter(Boolean).join(" + ");
        return cardHTML("m", r.id, r.name, desc, sp, cols[i % 3], true);
      }).join("")}</div></section>`;
  }
  w.innerHTML = html;
  const specOf = (card) => {
    if (card.dataset.k === "p") { const p = PRESETS.find((x) => x.id === card.dataset.id); return p && full(p.spec); }
    const r = load().find((x) => x.id === card.dataset.id); return r && full(r.spec);
  };
  w.addEventListener("click", (e) => {
    const card = e.target.closest(".bx-card");
    if (!card) return;
    if (e.target.closest(".bx-del")) {
      e.stopPropagation();
      store(load().filter((r) => r.id !== card.dataset.id));
      buzz(15); toast(T("bxDelT"));
      refreshWrap();
      return;
    }
    const sp = specOf(card);
    if (!sp || !valid(sp)) return;
    buzz(20);
    api.openBuilder({ preset: sp, step: 6 });
  });
  w.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("bx-card")) { e.preventDefault(); e.target.click(); } });
  w._specOf = specOf;
  return w;
}
function paintCards(w) {
  for (const card of w.querySelectorAll(".bx-card")) {
    const cv = card.querySelector("canvas"), sp = w._specOf(card);
    if (!cv || !sp || cv.dataset.w === String(cv.clientWidth)) continue;
    try { drawPreview(cv, sp); cv.dataset.w = String(cv.clientWidth); } catch (err) { console.warn(err); }
  }
}
function inject() {
  const B = $("#bBody");
  if (!B || $("#bSteps .stp.on")?.dataset.s !== "0") return;
  if (B.firstElementChild && B.firstElementChild.classList.contains("bx-wrap")) return;
  const key = lang + "|" + (localStorage.getItem(RKEY) || "");
  if (!wrapNode || wrapKey !== key) { wrapNode = buildWrap(); wrapKey = key; }
  B.prepend(wrapNode);
  requestAnimationFrame(() => paintCards(wrapNode));
}
function refreshWrap() {
  wrapKey = "";
  const old = $("#bBody .bx-wrap");
  if (!old) return;
  old.remove();
  inject();
}

// ——— результат: 📸 карточка и ❤️ сохранить ———
let cur = null, curSpec = null, curName = "";
function paintSave() {
  const b = $("#bxSave");
  if (!b || !curSpec) return;
  const saved = !!findSaved(curSpec);
  b.classList.toggle("saved", saved);
  b.innerHTML = `<i aria-hidden="true">${saved ? "💖" : "❤️"}</i><span>${saved ? T("bxSaved") : T("bxSave")}</span>`;
  b.setAttribute("aria-pressed", String(saved));
}
function mountResult(R) {
  if (!R || R.querySelector(".bx-res")) return;
  const row = el("div", { class: "bx-res" });
  row.innerHTML = `<button class="btn" id="bxCard" type="button"><i aria-hidden="true">📸</i><span>${T("bxCard")}</span></button><button class="btn" id="bxSave" type="button"></button>`;
  const share = R.querySelector("#rShare");
  if (share) share.before(row); else R.append(row);
  row.querySelector("#bxCard").onclick = (e) => { e.stopPropagation(); openPoster(); };
  row.querySelector("#bxSave").onclick = (e) => {
    e.stopPropagation();
    const ex = findSaved(curSpec);
    if (ex) { store(load().filter((r) => r.id !== ex.id)); toast(T("bxUnsavedT")); }
    else { store([{ id: "r" + Date.now().toString(36), name: curName, spec: clone(curSpec), at: Date.now() }, ...load()]); toast(T("bxSavedT")); buzz([10, 40, 20]); }
    paintSave();
  };
  paintSave();
}
on("roll:phase", (d) => { if (d && d.scene) cur = d.scene; });
on("roll:done", (d) => {
  if (!d) return;
  cur = d.scene || cur; curSpec = clone(d.spec);
  try { curName = api.jointName(); } catch { curName = "Stone Shop Roll"; }
  mountResult(d.el || $("#sRes"));
});

// ——— стряхнуть пепел ———
let ashBtn = null;
function mountStage() {
  const st = $("#stage");
  if (!st || ashBtn) return;
  ashBtn = el("button", { class: "pill bx-ash", id: "bxAsh", type: "button" });
  ashBtn.innerHTML = `🚬 <span>${T("bxAsh")}</span>`;
  ashBtn.onclick = (e) => { e.stopPropagation(); if (cur && !cur.dead && cur.flickAsh && cur.flickAsh()) buzz(25); };
  st.append(ashBtn);
  const R = $("#sRes");
  if (R && window.ResizeObserver) new ResizeObserver(() => st.style.setProperty("--resH", R.offsetHeight + "px")).observe(R);
  // опрос «можно стряхнуть» — только пока открыта сцена: стартует с первой фазой скрутки, сам гаснет после закрытия
  let ashT = 0;
  const tick = () => {
    const live = st.classList.contains("on") && cur && !cur.dead;
    ashBtn.classList.toggle("on", !!(live && typeof cur.canFlick === "function" && cur.canFlick()));
    if (!live) { clearInterval(ashT); ashT = 0; }
  };
  on("roll:phase", () => { if (!ashT) ashT = setInterval(tick, 220); });
}

// ——— постер 1080×1350 ———
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function spaced(g, txt, x, y, sp, align = "left") {
  let w = 0;
  for (const ch of txt) w += g.measureText(ch).width + sp;
  w -= sp;
  let cx = align === "right" ? x - w : align === "center" ? x - w / 2 : x;
  const a = g.textAlign; g.textAlign = "left";
  for (const ch of txt) { g.fillText(ch, cx, y); cx += g.measureText(ch).width + sp; }
  g.textAlign = a;
  return w;
}
function rrect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function fitLines(g, text, maxW, size0, minSize, font) {
  const words = text.split(/\s+/);
  for (let s = size0; s >= minSize; s -= 4) {
    g.font = font(s);
    if (g.measureText(text).width <= maxW) return { size: s, lines: [text] };
    // делим на две строки как можно ровнее
    let best = null;
    for (let i = 1; i < words.length; i++) {
      const a = words.slice(0, i).join(" "), b = words.slice(i).join(" ");
      const m = Math.max(g.measureText(a).width, g.measureText(b).width);
      if (m <= maxW && (!best || m < best.m)) best = { m, lines: [a, b] };
    }
    if (best && s <= size0 - 8) return { size: s, lines: best.lines };
  }
  g.font = font(minSize);
  return { size: minSize, lines: [text] };
}
function ellipsize(g, t, maxW) {
  if (g.measureText(t).width <= maxW) return t;
  while (t.length > 1 && g.measureText(t + "…").width > maxW) t = t.slice(0, -1);
  return t + "…";
}
function palm(g, x, y, h, lean, R) {
  g.save();
  g.fillStyle = "#040208";
  const tx = x + lean, ty = y - h;
  g.beginPath();
  g.moveTo(x - 16, y);
  g.quadraticCurveTo(x + lean * 0.2 - 10, y - h * 0.5, tx - 5, ty);
  g.lineTo(tx + 5, ty);
  g.quadraticCurveTo(x + lean * 0.2 + 10, y - h * 0.5, x + 16, y);
  g.closePath(); g.fill();
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI / 2 + (i / 8 - 0.5) * Math.PI * 1.7 + (R() - 0.5) * 0.2;
    const L = h * (0.32 + R() * 0.12);
    const ex = tx + Math.cos(a) * L, ey = ty + Math.sin(a) * L * 0.55 + L * 0.35;
    const mx = tx + Math.cos(a) * L * 0.5, my = ty + Math.sin(a) * L * 0.5 - L * 0.1;
    const nx = -Math.sin(a) * L * 0.09, ny = Math.cos(a) * L * 0.09;
    g.beginPath();
    g.moveTo(tx, ty);
    g.quadraticCurveTo(mx + nx, my + ny, ex, ey);
    g.quadraticCurveTo(mx - nx * 0.4, my - ny * 0.4 + L * 0.06, tx, ty);
    g.fill();
  }
  g.restore();
}
function planet(g, x, y, r, lv) {
  g.save();
  if (lv === 4) {
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < 260; i++) {
      const t = i / 260, arm = i % 2 ? Math.PI : 0, a = t * 7 + arm, d = t * r * 1.15;
      g.fillStyle = `rgba(${200 + 55 * t},${150 + 80 * (1 - t)},255,${0.9 - t * 0.6})`;
      g.beginPath(); g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.55, 1.6 + (1 - t) * 1.6, 0, Math.PI * 2); g.fill();
    }
    const c = g.createRadialGradient(x, y, 0, x, y, r * 0.5);
    c.addColorStop(0, "rgba(255,240,255,0.95)"); c.addColorStop(1, "rgba(180,120,255,0)");
    g.fillStyle = c; g.beginPath(); g.arc(x, y, r * 0.5, 0, Math.PI * 2); g.fill();
    g.restore(); return;
  }
  const base = [["#5fb8ff", "#1d4fa8"], ["#f4f0e2", "#9d9789"], ["#ff7a4a", "#8a2a12"], ["#f3d9a0", "#a8804a"]][lv];
  if (lv === 3) { // кольцо сзади
    g.strokeStyle = "rgba(255,230,180,0.55)"; g.lineWidth = r * 0.18;
    g.beginPath(); g.ellipse(x, y, r * 1.75, r * 0.5, -0.35, Math.PI, Math.PI * 2); g.stroke();
  }
  const gr = g.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r);
  gr.addColorStop(0, base[0]); gr.addColorStop(1, base[1]);
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.save(); g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.clip();
  const R = rng(lv * 97 + 5);
  if (lv === 0) { g.fillStyle = "#3fbf6a"; for (let i = 0; i < 5; i++) { g.beginPath(); g.ellipse(x + (R() - 0.5) * r * 1.4, y + (R() - 0.5) * r * 1.4, r * (0.2 + R() * 0.3), r * (0.12 + R() * 0.2), R() * 3, 0, Math.PI * 2); g.fill(); } }
  if (lv === 1) for (let i = 0; i < 7; i++) { g.fillStyle = "rgba(110,104,92,0.35)"; g.beginPath(); g.arc(x + (R() - 0.5) * r * 1.5, y + (R() - 0.5) * r * 1.5, r * (0.08 + R() * 0.16), 0, Math.PI * 2); g.fill(); }
  if (lv === 2) for (let i = 0; i < 5; i++) { g.fillStyle = "rgba(90,25,10,0.45)"; g.beginPath(); g.ellipse(x + (R() - 0.5) * r * 1.4, y + (R() - 0.5) * r * 1.4, r * (0.15 + R() * 0.25), r * 0.1, R() * 3, 0, Math.PI * 2); g.fill(); }
  if (lv === 3) for (let i = -2; i <= 2; i++) { g.fillStyle = i % 2 ? "rgba(160,110,60,0.35)" : "rgba(255,240,210,0.2)"; g.fillRect(x - r, y + i * r * 0.32 - r * 0.08, r * 2, r * 0.16); }
  const sh = g.createRadialGradient(x - r * 0.5, y - r * 0.5, r * 0.4, x, y, r * 1.1);
  sh.addColorStop(0, "rgba(0,0,0,0)"); sh.addColorStop(1, "rgba(0,0,0,0.55)");
  g.fillStyle = sh; g.fillRect(x - r, y - r, r * 2, r * 2);
  g.restore();
  if (lv === 3) {
    g.strokeStyle = "rgba(255,230,180,0.7)"; g.lineWidth = r * 0.18;
    g.beginPath(); g.ellipse(x, y, r * 1.75, r * 0.5, -0.35, 0, Math.PI); g.stroke();
  }
  g.restore();
}

async function renderPoster(sp, name, rows, mg, lv) {
  try {
    await Promise.all([
      document.fonts.load(`900 80px "Unbounded"`, name), document.fonts.load(`600 28px "Golos Text"`, rows.flat().join(" ")),
      document.fonts.load(`400 20px "JetBrains Mono"`, "STONE SHOP 0123456789"),
    ]);
  } catch { /* шрифты не критичны */ }
  const W = 1080, H = 1350;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  const R = rng([...name].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7));
  const DISP = (s) => `900 ${s}px Unbounded, system-ui, sans-serif`;
  const MONO = (s, w = 400) => `${w} ${s}px "JetBrains Mono", ui-monospace, monospace`;
  const BODY = (s, w = 600) => `${w} ${s}px "Golos Text", system-ui, sans-serif`;

  // ночь, неоновая дымка, звёзды
  let gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, "#0a0614"); gr.addColorStop(0.42, "#1b0d33"); gr.addColorStop(0.62, "#120a22"); gr.addColorStop(1, "#07050b");
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const haze = (x, y, r, col) => { const h = g.createRadialGradient(x, y, 0, x, y, r); h.addColorStop(0, col); h.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = h; g.fillRect(x - r, y - r, r * 2, r * 2); };
  haze(120, 380, 560, "rgba(255,63,164,0.26)");
  haze(980, 640, 520, "rgba(139,92,255,0.3)");
  haze(540, 1380, 700, "rgba(198,255,61,0.1)");
  for (let i = 0; i < 170; i++) {
    const x = R() * W, y = R() * 600, s = R() < 0.92 ? 0.6 + R() * 1.4 : 2 + R() * 1.4;
    g.fillStyle = `rgba(255,${235 + R() * 20},${220 + R() * 35},${0.35 + R() * 0.6})`;
    g.beginPath(); g.arc(x, y, s, 0, Math.PI * 2); g.fill();
    if (s > 2) { g.fillRect(x - s * 3, y - 0.5, s * 6, 1); g.fillRect(x - 0.5, y - s * 3, 1, s * 6); }
  }
  // полная луна с неоновым ореолом
  const mx = 790, my = 318, mr = 126;
  g.save(); g.globalCompositeOperation = "lighter";
  haze(mx, my, mr * 3.4, "rgba(255,236,190,0.22)");
  g.restore();
  g.save();
  g.shadowColor = "rgba(198,255,61,0.9)"; g.shadowBlur = 40;
  g.strokeStyle = "rgba(198,255,61,0.85)"; g.lineWidth = 4;
  g.beginPath(); g.arc(mx, my, mr * 1.14, 0, Math.PI * 2); g.stroke();
  g.shadowColor = "rgba(255,63,164,0.9)"; g.strokeStyle = "rgba(255,63,164,0.6)"; g.lineWidth = 2;
  g.beginPath(); g.arc(mx, my, mr * 1.24, 0, Math.PI * 2); g.stroke();
  g.restore();
  gr = g.createRadialGradient(mx - mr * 0.35, my - mr * 0.35, mr * 0.1, mx, my, mr);
  gr.addColorStop(0, "#fffdf2"); gr.addColorStop(0.6, "#f1e6c2"); gr.addColorStop(1, "#cdbb88");
  g.fillStyle = gr; g.beginPath(); g.arc(mx, my, mr, 0, Math.PI * 2); g.fill();
  g.save(); g.beginPath(); g.arc(mx, my, mr, 0, Math.PI * 2); g.clip();
  for (let i = 0; i < 6; i++) { g.fillStyle = "rgba(150,135,95,0.2)"; g.beginPath(); g.ellipse(mx + (R() - 0.5) * mr * 1.3, my + (R() - 0.5) * mr * 1.3, mr * (0.2 + R() * 0.25), mr * (0.14 + R() * 0.18), R() * 3, 0, Math.PI * 2); g.fill(); }
  for (let i = 0; i < 16; i++) {
    const x = mx + (R() - 0.5) * mr * 1.8, y = my + (R() - 0.5) * mr * 1.8, r = mr * (0.03 + R() * 0.08);
    g.fillStyle = "rgba(140,122,84,0.32)"; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "rgba(255,255,240,0.35)"; g.lineWidth = 1.5; g.beginPath(); g.arc(x + r * 0.15, y + r * 0.15, r, Math.PI * 0.1, Math.PI * 0.9); g.stroke();
  }
  g.restore();
  // море и лунная дорожка
  const hz = 640;
  gr = g.createLinearGradient(0, hz, 0, 860);
  gr.addColorStop(0, "#1a1035"); gr.addColorStop(1, "#07050b");
  g.fillStyle = gr; g.fillRect(0, hz, W, 220);
  g.save(); g.globalCompositeOperation = "lighter";
  for (let i = 0; i < 46; i++) {
    const t = i / 46, y = hz + 4 + t * t * 200, w = 30 + R() * 110 * (0.4 + t);
    g.fillStyle = `rgba(255,236,190,${0.42 * (1 - t)})`;
    g.fillRect(mx - w / 2 + (R() - 0.5) * 60 * t, y, w, 2 + t * 3);
  }
  g.restore();
  g.fillStyle = "rgba(198,255,61,0.35)"; g.fillRect(0, hz, W, 1.5);
  // пальмы-силуэты
  palm(g, 70, 700, 470, 60, R);
  palm(g, 1010, 720, 330, -50, R);
  palm(g, 930, 730, 230, -26, R);

  // главный герой: джойнт или бонг
  const t = performance.now() / 1000;
  const SC = 2.4; // дым считаем в «экранном» масштабе и растягиваем
  const sm = new Smoke(260);
  let tip;
  if (sp.method === "bong") {
    const h = 520;
    const L = drawBeakerBong(g, { x: 540, y: 650, h, mix: mixTexture(sp), fill: 1, burn: 1, puff: 0, time: t, smoke: { top: 0.9, bottom: 0.3, dens: 0.42 }, bubbles: [], agit: 0 });
    tip = L && L.lip ? { x: L.lip.x, y: L.lip.y - 6 } : { x: 540, y: 160 };
  } else {
    const sz = sizeOf(sp);
    const k = Math.min(880 / (sz.len * 1.1), 150 / (sz.r * 2));
    const ang = -0.17, cx = 520, cy = 470, burn = 0.05;
    drawJoint(g, sp, { x: cx, y: cy, k, angle: ang, appear: 1, time: t, burn, puff: 0.15, twist: 1, ash: 0.7 });
    const G = jointGeom(sp, k);
    const d = G.len * (1 - burn * 0.72) - G.len / 2 + G.r1 * 0.3;
    tip = { x: cx + Math.cos(ang) * d, y: cy + Math.sin(ang) * d };
  }
  const lt = { x: tip.x / SC, y: tip.y / SC };
  for (let i = 0; i < 200; i++) {
    if (Math.random() < 0.5) sm.emit(lt.x, lt.y, 1, 0.7);
    sm.wisp(lt.x + (Math.random() - 0.5) * 0.6, lt.y);
    sm.step(1 / 30);
  }
  g.save(); g.scale(SC, SC);
  const lgt = sp.method === "bong" ? null : { x: lt.x, y: lt.y, k: 0.7, r: 1 };
  sm.draw(g, lgt); g.globalAlpha = 0.6; sm.draw(g, lgt); g.globalAlpha = 1;
  g.restore();

  // подложка под текст
  gr = g.createLinearGradient(0, 600, 0, 860);
  gr.addColorStop(0, "rgba(7,5,11,0)"); gr.addColorStop(1, "rgba(7,5,11,0.92)");
  g.fillStyle = gr; g.fillRect(0, 600, W, 260);
  g.fillStyle = "rgba(7,5,11,0.92)"; g.fillRect(0, 860, W, H - 860);

  // шапка
  g.textBaseline = "alphabetic";
  g.fillStyle = "#fff"; g.font = DISP(40); g.fillText("STONE", 60, 104);
  const sw = g.measureText("STONE ").width;
  g.font = `500 40px Unbounded, system-ui, sans-serif`; g.fillText("SHOP", 60 + sw, 104);
  g.fillStyle = "#c6ff3d"; g.font = MONO(18, 700); spaced(g, "BY GTR", 62, 134, 6);
  g.fillStyle = "rgba(255,255,255,0.75)"; g.font = MONO(18); spaced(g, "KOH PHANGAN", W - 60, 98, 5, "right");
  g.fillStyle = "#ff3fa4"; spaced(g, "FULL MOON EDITION", W - 60, 128, 5, "right");

  // имя
  g.fillStyle = "#ff3fa4"; g.font = MONO(20, 700); spaced(g, "★ " + T("bxSig"), 60, 690, 6);
  const nm = fitLines(g, name.toUpperCase(), 960, 92, 52, DISP);
  let y = 700;
  g.font = DISP(nm.size);
  for (const line of nm.lines) {
    y += nm.size * 1.02;
    g.save(); g.shadowColor = "rgba(198,255,61,0.55)"; g.shadowBlur = 34; g.fillStyle = "#fff"; g.fillText(line, 58, y); g.restore();
    g.fillStyle = "#fff"; g.fillText(line, 58, y);
  }
  // рецепт
  const statsY = 1106;
  const rTop = y + 36, avail = statsY - 26 - rTop;
  const rh = Math.min(48, avail / Math.max(1, rows.length));
  rows.forEach(([a, b], i) => {
    const ry = rTop + i * rh;
    g.strokeStyle = "rgba(255,255,255,0.1)"; g.setLineDash([4, 6]); g.lineWidth = 1;
    g.beginPath(); g.moveTo(60, ry + rh - 4); g.lineTo(W - 60, ry + rh - 4); g.stroke(); g.setLineDash([]);
    g.fillStyle = "#a99cbd"; g.font = MONO(Math.min(18, rh * 0.4), 700); spaced(g, String(a).toUpperCase(), 60, ry + rh * 0.66, 3);
    g.fillStyle = "#fff"; g.font = BODY(Math.min(27, rh * 0.58));
    g.textAlign = "right"; g.fillText(ellipsize(g, String(b), 700), W - 60, ry + rh * 0.68); g.textAlign = "left";
  });
  // три плитки: высота, ТГК, вес
  const tw = (960 - 2 * 18) / 3, th = 136;
  const tiles = [
    [T("bxAlt"), T("lvl")[lv], "#c6ff3d"],
    [T("bxThc"), `≈ ${Math.round(mg)} ${T("bxMg")}`, "#ff3fa4"],
    [T("bxW"), `${fmtG(calc(sp).fill)} ${T("grams")}`, "#8b5cff"],
  ];
  tiles.forEach(([lab, val, col], i) => {
    const x = 60 + i * (tw + 18);
    rrect(g, x, statsY, tw, th, 26);
    const tg = g.createLinearGradient(x, statsY, x + tw, statsY + th);
    tg.addColorStop(0, "rgba(255,255,255,0.07)"); tg.addColorStop(1, "rgba(255,255,255,0.02)");
    g.fillStyle = tg; g.fill();
    g.strokeStyle = col; g.globalAlpha = 0.55; g.lineWidth = 2; g.stroke(); g.globalAlpha = 1;
    let tx = x + 24;
    if (i === 0) { planet(g, x + 52, statsY + th / 2, 25, lv); tx = x + 112; }
    g.fillStyle = col; g.font = MONO(16, 700); spaced(g, lab, tx, statsY + 50, 4);
    g.fillStyle = "#fff";
    let fs = 34; g.font = DISP(fs);
    while (fs > 15 && g.measureText(val.toUpperCase()).width > x + tw - 20 - tx) { fs -= 2; g.font = DISP(fs); }
    g.fillText(val.toUpperCase(), tx, statsY + 98);
  });
  // подвал
  g.fillStyle = "#c6ff3d"; g.beginPath(); g.arc(66, 1294, 6, 0, Math.PI * 2); g.fill();
  g.fillStyle = "rgba(255,255,255,0.8)"; g.font = MONO(18, 700); spaced(g, "STONE SHOP BY GTR", 84, 1300, 4);
  g.fillStyle = "#a99cbd"; g.font = MONO(18); spaced(g, T("bxFoot"), W - 60, 1300, 3, "right");
  return c;
}

let modal = null, posterBlob = null, posterName = "";
function mountModal() {
  if (modal) return;
  modal = el("div", { class: "bx-modal", id: "bxModal", role: "dialog", "aria-modal": "true" });
  modal.innerHTML = `<div class="bx-mbox">
      <button class="pill bx-x" id="bxX" type="button">✕</button>
      <div class="bx-shot"><img id="bxImg" alt=""><div class="bx-load" id="bxLoad"></div></div>
      <div class="bx-mact"><button class="btn pink" id="bxShare" type="button"></button><button class="btn lime" id="bxDl" type="button"></button></div>
    </div>`;
  document.body.append(modal);
  modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(); });
  modal.querySelector("#bxX").onclick = closeModal;
  modal.querySelector("#bxDl").onclick = download;
  modal.querySelector("#bxShare").onclick = share;
  window.addEventListener("keydown", (e) => { if (e.key === "Escape" && modal.classList.contains("on")) { e.stopImmediatePropagation(); closeModal(); } }, true);
  paintModal();
}
function paintModal() {
  if (!modal) return;
  modal.querySelector("#bxShare").innerHTML = `↗ ${T("bxShare")}`;
  modal.querySelector("#bxDl").innerHTML = `⬇ ${T("bxDl")}`;
  modal.querySelector("#bxLoad").textContent = T("bxRender");
  modal.querySelector("#bxX").setAttribute("aria-label", T("bxClose"));
}
function closeModal() {
  modal.classList.remove("on");
  const img = modal.querySelector("#bxImg");
  if (img.src.startsWith("blob:")) URL.revokeObjectURL(img.src);
  img.removeAttribute("src");
}
const fileOf = () => new File([posterBlob], posterName, { type: "image/png" });
const canShareFile = () => { try { return !!(posterBlob && navigator.canShare && navigator.canShare({ files: [fileOf()] })); } catch { return false; } };
async function openPoster() {
  if (!curSpec) return;
  mountModal();
  modal.classList.add("on", "busy");
  posterBlob = null;
  modal.querySelector("#bxShare").style.display = "none";
  let rows = [], mg = 0, lv = 0;
  try { rows = api.recapRows(); mg = api.thcMg(); lv = api.level(); } catch { const m = calc(curSpec); mg = m.mg; lv = m.lv; }
  try {
    const cv = await renderPoster(curSpec, curName, rows, mg, lv);
    posterBlob = await new Promise((res) => cv.toBlob(res, "image/png"));
    posterName = `stone-shop-${curName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "roll"}.png`;
    if (!modal.classList.contains("on")) return;
    modal.querySelector("#bxImg").src = URL.createObjectURL(posterBlob);
    modal.classList.remove("busy");
    if (canShareFile()) modal.querySelector("#bxShare").style.display = "";
  } catch (err) {
    console.warn(err);
    modal.classList.remove("on", "busy");
  }
}
async function share() {
  if (!canShareFile()) return download();
  try { await navigator.share({ files: [fileOf()], title: curName, text: `${curName} — Stone Shop by GTR` }); }
  catch (e) { if (e && e.name !== "AbortError") download(); }
}
function download() {
  if (!posterBlob) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(posterBlob);
  a.download = posterName;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast(T("bxDlT"));
}

// ——— запуск и язык ———
onReady(() => {
  const B = $("#bBody");
  if (B) new MutationObserver(inject).observe(B, { childList: true });
  inject();
  mountStage();
});
on("lang", () => {
  wrapKey = "";
  refreshWrap();
  const c = $("#bxCard span"); if (c) c.textContent = T("bxCard");
  paintSave();
  if (ashBtn) ashBtn.querySelector("span").textContent = T("bxAsh");
  paintModal();
});
addEventListener("resize", () => { if (wrapNode && wrapNode.isConnected) requestAnimationFrame(() => paintCards(wrapNode)); });
