// Иллюстрации карточек (всё, что не шишки) — рисуется на canvas.
import { drawJoint } from "./roll.js";
import { rng } from "./bud.js";

const cache = new Map();

export function productArt(prod, size = 360) {
  const key = prod.id + size;
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  g.scale(size / 100, size / 100);
  g.lineJoin = "round"; g.lineCap = "round";
  const a = prod.art || {};
  const fn = ART[a.k] || ART.glass;
  // мягкая тень
  g.fillStyle = "rgba(0,0,0,0.35)";
  g.beginPath(); g.ellipse(50, 88, 30, 5, 0, 0, Math.PI * 2); g.fill();
  fn(g, a, prod, size);
  cache.set(key, c);
  return c;
}

const lin = (g, x0, y0, x1, y1, stops) => {
  const gr = g.createLinearGradient(x0, y0, x1, y1);
  stops.forEach(([o, c]) => gr.addColorStop(o, c));
  return gr;
};

function glassBody(g, x0, x1, y0, y1, taper = 0) {
  g.beginPath();
  g.moveTo(x0, y0); g.lineTo(x1, y0); g.lineTo(x1 - taper, y1); g.lineTo(x0 + taper, y1); g.closePath();
}

function ice(g, x, y, s, rot) {
  g.save(); g.translate(x, y); g.rotate(rot);
  g.fillStyle = "rgba(255,255,255,0.35)";
  g.strokeStyle = "rgba(255,255,255,0.7)"; g.lineWidth = 0.6;
  g.beginPath(); g.roundRect(-s / 2, -s / 2, s, s, 1.5); g.fill(); g.stroke();
  g.fillStyle = "rgba(255,255,255,0.6)"; g.fillRect(-s / 2 + 1, -s / 2 + 1, s * 0.3, s * 0.15);
  g.restore();
}

function garnish(g, kind, x, y) {
  if (kind === "straw") {
    g.strokeStyle = "#ff3fa4"; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(x, y + 20); g.lineTo(x + 4, y - 10); g.lineTo(x + 12, y - 16); g.stroke();
  } else if (kind === "mango") {
    g.fillStyle = "#ffb000";
    g.beginPath(); g.ellipse(x + 2, y - 2, 9, 5, -0.5, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#e07a00"; g.lineWidth = 0.6;
    for (let i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(x - 4 + i * 3, y - 5); g.lineTo(x + i * 3, y + 2); g.stroke(); }
  } else if (kind === "lime" || kind === "orange") {
    const c = kind === "lime" ? ["#9be15d", "#d9ff9a"] : ["#ff8a1a", "#ffd08a"];
    g.fillStyle = c[0]; g.beginPath(); g.arc(x + 4, y - 2, 8, 0, Math.PI * 2); g.fill();
    g.fillStyle = c[1]; g.beginPath(); g.arc(x + 4, y - 2, 6.6, 0, Math.PI * 2); g.fill();
    g.strokeStyle = c[0]; g.lineWidth = 0.7;
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; g.beginPath(); g.moveTo(x + 4, y - 2); g.lineTo(x + 4 + Math.cos(a) * 6.5, y - 2 + Math.sin(a) * 6.5); g.stroke(); }
    g.strokeStyle = "#ff3fa4"; g.lineWidth = 2; g.beginPath(); g.moveTo(x - 6, y + 22); g.lineTo(x - 2, y - 12); g.stroke();
  } else if (kind === "mint" || kind === "leaf" || kind === "chili") {
    if (kind === "chili") {
      g.fillStyle = "#e3262f"; g.beginPath(); g.moveTo(x, y - 6); g.quadraticCurveTo(x + 12, y - 4, x + 14, y + 6); g.quadraticCurveTo(x + 6, y, x - 2, y - 2); g.fill();
      g.fillStyle = "#2f9e44"; g.fillRect(x - 3, y - 8, 4, 3);
      return;
    }
    for (let i = 0; i < 4; i++) {
      g.save(); g.translate(x + i * 2, y - 2); g.rotate(-0.9 + i * 0.6);
      g.fillStyle = i % 2 ? "#3fae5a" : "#2c8a46";
      g.beginPath(); g.ellipse(0, -5, 3.2, 6, 0, 0, Math.PI * 2); g.fill();
      g.restore();
    }
  }
}

const ART = {
  preroll(g, a, prod, size) {
    g.setTransform(1, 0, 0, 1, 0, 0);
    const spec = { method: "cone", size: prod.id === "pr-gold" ? "cannon" : prod.id === "pr-sleep" ? "114" : "ks", paper: a.paper, filter: prod.id === "pr-gold" ? "glass" : "crutch", strains: a.strains.map((id) => ({ id, g: 0.5 })), addons: [], toppings: a.top || [] };
    const k = size / 150;
    g.fillStyle = "rgba(0,0,0,0)";
    if (prod.id === "pr-sleep") {
      [-0.22, 0, 0.22].forEach((dy, i) => drawJoint(g, spec, { x: size / 2, y: size * (0.5 + dy), k: k * 1.1, angle: -0.35 + i * 0.05, appear: 1 }));
    } else drawJoint(g, spec, { x: size / 2, y: size / 2, k, angle: -0.6, appear: 1, time: 1 });
  },
  hash(g, a) {
    const R = rng(5);
    g.fillStyle = lin(g, 20, 30, 80, 80, [[0, "#a87a45"], [0.5, a.c], [1, "#3e2610"]]);
    g.beginPath(); g.moveTo(22, 44); g.lineTo(60, 30); g.lineTo(82, 46); g.lineTo(78, 72); g.lineTo(40, 84); g.lineTo(18, 66); g.closePath(); g.fill();
    g.fillStyle = "rgba(255,255,255,0.12)";
    g.beginPath(); g.moveTo(22, 44); g.lineTo(60, 30); g.lineTo(82, 46); g.lineTo(44, 58); g.closePath(); g.fill();
    for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(${R() < 0.5 ? "30,18,6" : "220,190,140"},${0.15 + R() * 0.2})`; g.fillRect(20 + R() * 60, 32 + R() * 50, 1, 1); }
    g.strokeStyle = "rgba(255,230,180,0.5)"; g.lineWidth = 1;
    g.font = "900 9px Unbounded, sans-serif"; g.fillStyle = "rgba(40,20,5,0.55)"; g.textAlign = "center";
    g.save(); g.translate(50, 58); g.rotate(-0.25); g.fillText("GTR", 0, 0); g.restore();
  },
  rosin(g, a) {
    g.fillStyle = "#f5f0e6"; g.beginPath(); g.roundRect(14, 40, 72, 44, 3); g.fill();
    g.strokeStyle = "rgba(0,0,0,0.08)"; g.stroke();
    g.fillStyle = lin(g, 30, 45, 70, 80, [[0, "#ffe7a0"], [0.5, a.c], [1, "#b8741a"]]);
    g.beginPath(); g.moveTo(28, 62); g.bezierCurveTo(30, 44, 64, 42, 72, 56); g.bezierCurveTo(78, 70, 56, 80, 40, 76); g.bezierCurveTo(30, 74, 26, 70, 28, 62); g.fill();
    g.fillStyle = "rgba(255,255,255,0.75)"; g.beginPath(); g.ellipse(44, 54, 9, 3, -0.3, 0, Math.PI * 2); g.fill();
  },
  kief(g, a) {
    g.fillStyle = "rgba(200,230,255,0.25)"; g.strokeStyle = "rgba(255,255,255,0.6)"; g.lineWidth = 1.2;
    g.beginPath(); g.roundRect(28, 30, 44, 54, 6); g.fill(); g.stroke();
    g.fillStyle = "#222"; g.beginPath(); g.roundRect(26, 24, 48, 9, 3); g.fill();
    const R = rng(9);
    g.fillStyle = a.c; g.beginPath(); g.moveTo(30, 82); g.quadraticCurveTo(50, 50, 70, 82); g.fill();
    for (let i = 0; i < 200; i++) { g.fillStyle = `rgba(255,250,220,${R() * 0.6})`; g.fillRect(32 + R() * 36, 62 + R() * 20, 0.8, 0.8); }
  },
  brownie(g) {
    g.fillStyle = "#3a2214"; g.beginPath(); g.moveTo(20, 50); g.lineTo(62, 38); g.lineTo(84, 52); g.lineTo(84, 66); g.lineTo(42, 80); g.lineTo(20, 64); g.closePath(); g.fill();
    g.fillStyle = "#5a3520"; g.beginPath(); g.moveTo(20, 50); g.lineTo(62, 38); g.lineTo(84, 52); g.lineTo(42, 64); g.closePath(); g.fill();
    g.strokeStyle = "#7a4a2c"; g.lineWidth = 0.8;
    [[30, 50, 46, 46], [50, 56, 66, 48], [40, 48, 52, 55]].forEach(([a, b, c, d]) => { g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); });
    g.fillStyle = "#7bd88f"; g.font = "10px sans-serif"; g.fillText("✦", 56, 50);
  },
  gummy(g, a) {
    const cols = ["#ffb000", "#ff5f3d", "#ffd84d", "#ff8a1a", "#9be15d"];
    cols.forEach((c, i) => {
      const x = 22 + (i % 3) * 22 + (i > 2 ? 11 : 0), y = i > 2 ? 64 : 46;
      g.fillStyle = c; g.beginPath(); g.roundRect(x, y, 18, 16, 5); g.fill();
      g.fillStyle = "rgba(255,255,255,0.45)"; g.beginPath(); g.ellipse(x + 6, y + 4, 4, 2, -0.3, 0, Math.PI * 2); g.fill();
      g.fillStyle = "rgba(255,255,255,0.8)";
      const R = rng(i + 1);
      for (let k = 0; k < 12; k++) g.fillRect(x + R() * 18, y + R() * 16, 0.9, 0.9);
    });
    void a;
  },
  cookie(g) {
    g.fillStyle = "#d9a65a"; g.beginPath(); g.arc(50, 60, 26, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#c48a3e"; g.beginPath(); g.arc(50, 60, 26, 0.3, 2.2); g.lineTo(50, 60); g.fill();
    const R = rng(3);
    for (let i = 0; i < 9; i++) { g.fillStyle = R() < 0.5 ? "#fff8e6" : "#4a2a14"; g.beginPath(); g.arc(34 + R() * 32, 46 + R() * 28, 2.2, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = "rgba(255,255,255,0.8)"; g.beginPath(); g.arc(68, 30, 7, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#0a0b0d"; g.beginPath(); g.arc(71, 28, 6, 0, Math.PI * 2); g.fill();
  },
  glass(g, a) {
    const top = 30, bot = 86;
    // жидкость
    g.save();
    glassBody(g, 30, 70, top + 8, bot, 3); g.clip();
    g.fillStyle = lin(g, 0, top, 0, bot, [[0, a.c2 || a.c], [1, a.c]]);
    g.fillRect(20, top + 8, 60, 60);
    if (a.top) { g.fillStyle = a.top; g.fillRect(20, top + 8, 60, 10); }
    ice(g, 42, 46, 11, 0.3); ice(g, 56, 52, 10, -0.4); ice(g, 47, 62, 9, 0.8);
    g.restore();
    // стекло
    glassBody(g, 30, 70, top, bot, 3);
    g.fillStyle = "rgba(255,255,255,0.08)"; g.fill();
    g.strokeStyle = "rgba(255,255,255,0.65)"; g.lineWidth = 1.2; g.stroke();
    g.fillStyle = "rgba(255,255,255,0.35)"; g.fillRect(33, top + 4, 2.5, bot - top - 10);
    garnish(g, a.g, 60, top);
  },
  coupe(g, a) {
    g.strokeStyle = "rgba(255,255,255,0.7)"; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(50, 58); g.lineTo(50, 82); g.moveTo(38, 84); g.lineTo(62, 84); g.stroke();
    g.fillStyle = lin(g, 0, 36, 0, 58, [[0, a.c], [1, a.c]]);
    g.beginPath(); g.moveTo(24, 38); g.quadraticCurveTo(50, 70, 76, 38); g.closePath(); g.fill();
    if (a.foam) { g.fillStyle = "#e9d2a8"; g.beginPath(); g.ellipse(50, 39, 25, 3.5, 0, 0, Math.PI * 2); g.fill(); [44, 50, 56].forEach((x) => { g.fillStyle = "#3b2416"; g.beginPath(); g.ellipse(x, 39, 2, 1.2, 0, 0, Math.PI * 2); g.fill(); }); }
    g.beginPath(); g.moveTo(22, 34); g.quadraticCurveTo(50, 74, 78, 34); g.stroke();
    if (a.g === "chili") {
      g.strokeStyle = "#e3262f"; g.lineWidth = 2; g.setLineDash([1, 2]); g.beginPath(); g.moveTo(22, 34); g.lineTo(78, 34); g.stroke(); g.setLineDash([]);
      garnish(g, "chili", 66, 30);
    }
  },
  coconut(g, a) {
    g.fillStyle = lin(g, 25, 30, 75, 85, [[0, "#9ad35a"], [1, "#3f7a22"]]);
    g.beginPath(); g.arc(50, 62, 26, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#f4f1e4"; g.beginPath(); g.ellipse(50, 40, 12, 4.5, 0, 0, Math.PI * 2); g.fill();
    if (a.rum) { g.fillStyle = "#fff6d8"; g.beginPath(); g.ellipse(50, 40, 9, 3, 0, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = "rgba(255,255,255,0.25)"; g.beginPath(); g.ellipse(38, 56, 6, 12, 0.4, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#ff3fa4"; g.lineWidth = 2.4; g.beginPath(); g.moveTo(52, 42); g.lineTo(60, 14); g.stroke();
    if (a.rum) {
      g.strokeStyle = "#c8a26b"; g.lineWidth = 1; g.beginPath(); g.moveTo(44, 42); g.lineTo(36, 18); g.stroke();
      g.fillStyle = "#00e5ff"; g.beginPath(); g.moveTo(24, 22); g.quadraticCurveTo(36, 8, 48, 20); g.closePath(); g.fill();
    }
  },
  bottle(g, a) {
    g.fillStyle = lin(g, 38, 0, 62, 0, [[0, a.c], [0.3, "rgba(255,255,255,0.5)"], [0.45, a.c], [1, "#0b2a10"]]);
    g.beginPath(); g.moveTo(45, 14); g.lineTo(55, 14); g.lineTo(55, 30); g.quadraticCurveTo(64, 36, 64, 46); g.lineTo(64, 86); g.lineTo(36, 86); g.lineTo(36, 46); g.quadraticCurveTo(36, 36, 45, 30); g.closePath(); g.fill();
    g.fillStyle = a.beer ? "#f2c230" : "#f6efe0"; g.fillRect(36, 54, 28, 20);
    g.fillStyle = "#111"; g.font = "800 6px Unbounded, sans-serif"; g.textAlign = "center"; g.fillText(a.beer ? "CHANG" : "BUCHA", 50, 66);
    g.fillStyle = "#d4d4d4"; g.fillRect(44, 11, 12, 4);
  },
  bucket(g, a) {
    g.fillStyle = lin(g, 26, 0, 74, 0, [[0, a.c], [0.3, "#ff8acb"], [1, "#b0006a"]]);
    g.beginPath(); g.moveTo(26, 42); g.lineTo(74, 42); g.lineTo(68, 86); g.lineTo(32, 86); g.closePath(); g.fill();
    g.strokeStyle = "#ffd1ea"; g.lineWidth = 1.5; g.beginPath(); g.ellipse(50, 42, 24, 4, 0, 0, Math.PI * 2); g.stroke();
    ["#39ff14", "#00e5ff", "#fff200", "#ff3fa4"].forEach((c, i) => { g.strokeStyle = c; g.lineWidth = 2; g.beginPath(); g.moveTo(40 + i * 6, 46); g.lineTo(34 + i * 9, 12 + i * 2); g.stroke(); });
    g.strokeStyle = "#999"; g.lineWidth = 1; g.beginPath(); g.moveTo(26, 44); g.quadraticCurveTo(50, 2, 74, 44); g.stroke();
    g.fillStyle = "#fff"; g.font = "900 7px Unbounded, sans-serif"; g.textAlign = "center"; g.fillText("FULL", 50, 62); g.fillText("MOON", 50, 71);
  },
  mug(g, a) {
    g.fillStyle = lin(g, 30, 0, 70, 0, [[0, "#7a3b17"], [0.35, "#f0a46a"], [0.6, "#b8642e"], [1, "#5a2a10"]]);
    g.beginPath(); g.roundRect(30, 38, 36, 48, 3); g.fill();
    g.strokeStyle = "#b8642e"; g.lineWidth = 4; g.beginPath(); g.arc(68, 60, 9, -1.3, 1.3); g.stroke();
    g.fillStyle = a.c; g.beginPath(); g.ellipse(48, 38, 18, 3.5, 0, 0, Math.PI * 2); g.fill();
    garnish(g, "lime", 54, 36);
  },
  pouch(g, a) {
    g.fillStyle = lin(g, 22, 30, 78, 86, [[0, a.c], [1, "#222"]]);
    g.beginPath(); g.moveTo(22, 34); g.lineTo(78, 30); g.lineTo(82, 82); g.lineTo(20, 86); g.closePath(); g.fill();
    g.fillStyle = "rgba(255,255,255,0.15)"; g.beginPath(); g.moveTo(22, 34); g.lineTo(78, 30); g.lineTo(78, 44); g.lineTo(22, 48); g.closePath(); g.fill();
    g.fillStyle = "#6b4527"; for (let i = 0; i < 14; i++) { g.fillRect(30 + i * 3, 28 - (i % 3), 2, 4); }
    g.fillStyle = "rgba(0,0,0,0.75)"; g.fillRect(28, 66, 44, 10);
    g.fillStyle = "#fff"; g.font = "700 4px sans-serif"; g.textAlign = "center"; g.fillText("SMOKING KILLS", 50, 72);
  },
  pack(g) {
    g.fillStyle = "#f2f2f2"; g.fillRect(32, 30, 36, 56);
    g.fillStyle = "#c81d25"; g.fillRect(32, 30, 36, 18);
    g.fillStyle = "#e9d8b0"; for (let i = 0; i < 3; i++) g.fillRect(38 + i * 9, 20, 7, 14);
    g.fillStyle = "#b07a3c"; for (let i = 0; i < 3; i++) g.fillRect(38 + i * 9, 20, 7, 4);
    g.fillStyle = "rgba(0,0,0,0.8)"; g.fillRect(32, 64, 36, 16);
    g.fillStyle = "#fff"; g.font = "700 4px sans-serif"; g.textAlign = "center"; g.fillText("SMOKING KILLS", 50, 73);
  },
  cigar(g) {
    g.save(); g.translate(50, 56); g.rotate(-0.5);
    g.fillStyle = lin(g, 0, -7, 0, 7, [[0, "#2a170b"], [0.3, "#8a5a32"], [1, "#2a170b"]]);
    g.beginPath(); g.roundRect(-38, -7, 76, 14, 7); g.fill();
    g.fillStyle = "#c8a03a"; g.fillRect(-26, -7, 10, 14);
    g.fillStyle = "#7a1010"; g.fillRect(-24, -7, 6, 14);
    g.restore();
  },
  shisha(g) {
    g.fillStyle = lin(g, 30, 0, 70, 0, [[0, "rgba(120,60,200,0.7)"], [0.4, "rgba(220,180,255,0.6)"], [1, "rgba(80,20,160,0.8)"]]);
    g.beginPath(); g.ellipse(50, 74, 18, 14, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#c9a227"; g.fillRect(47, 22, 6, 46);
    g.fillStyle = "#8a2a1a"; g.beginPath(); g.moveTo(40, 22); g.lineTo(60, 22); g.lineTo(56, 12); g.lineTo(44, 12); g.closePath(); g.fill();
    g.fillStyle = "#ff7a1a"; g.fillRect(45, 9, 10, 3);
    g.strokeStyle = "#333"; g.lineWidth = 2.5; g.beginPath(); g.moveTo(53, 48); g.bezierCurveTo(80, 50, 82, 80, 72, 88); g.stroke();
  },
  papers(g, a) {
    g.fillStyle = a.c; g.beginPath(); g.roundRect(24, 40, 52, 30, 2); g.fill();
    g.fillStyle = "#f6efe0"; g.fillRect(28, 34, 44, 8);
    g.fillStyle = "#3a2a16"; g.font = "900 9px Unbounded, sans-serif"; g.textAlign = "center"; g.fillText("RAW", 50, 60);
    g.fillStyle = "#e9dcc0"; g.fillRect(56, 74, 22, 8); g.fillRect(58, 76, 22, 8);
  },
  grinder(g) {
    g.fillStyle = lin(g, 22, 40, 78, 86, [[0, "#c8c8d2"], [1, "#3a3a44"]]);
    g.beginPath(); g.ellipse(50, 70, 28, 10, 0, 0, Math.PI * 2); g.fill();
    g.fillRect(22, 46, 56, 24);
    g.fillStyle = lin(g, 22, 30, 78, 50, [[0, "#e6e6ee"], [1, "#6a6a76"]]);
    g.beginPath(); g.ellipse(50, 46, 28, 10, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "rgba(0,0,0,0.25)"; for (let i = 0; i < 12; i++) { g.beginPath(); g.moveTo(24 + i * 4.6, 50); g.lineTo(24 + i * 4.6, 66); g.stroke(); }
    g.fillStyle = "#111"; g.font = "800 6px Unbounded, sans-serif"; g.textAlign = "center"; g.fillText("GTR", 50, 48);
  },
  lighter(g, a) {
    g.fillStyle = a.c; g.beginPath(); g.roundRect(40, 34, 20, 52, 4); g.fill();
    g.fillStyle = "rgba(255,255,255,0.35)"; g.fillRect(43, 38, 3, 44);
    g.fillStyle = "#bbb"; g.fillRect(41, 26, 18, 9);
    g.fillStyle = "#ff9a1a"; g.beginPath(); g.moveTo(50, 6); g.quadraticCurveTo(58, 18, 50, 25); g.quadraticCurveTo(42, 18, 50, 6); g.fill();
    g.fillStyle = "#fff2a8"; g.beginPath(); g.moveTo(50, 13); g.quadraticCurveTo(54, 20, 50, 24); g.quadraticCurveTo(46, 20, 50, 13); g.fill();
  },
  bong(g, a) {
    // стеклянный бонг: колба (бикер/прямая), вода, шахта с чашей, знак GTR на стекле
    const c = a.c || "#9fd8ff", beaker = a.shape !== "tube";
    g.fillStyle = lin(g, 30, 0, 70, 0, [[0, "rgba(255,255,255,0.10)"], [0.3, "rgba(255,255,255,0.32)"], [0.55, "rgba(255,255,255,0.08)"], [1, "rgba(255,255,255,0.22)"]]);
    g.strokeStyle = "rgba(220,240,255,0.75)"; g.lineWidth = 1.2;
    g.beginPath();
    if (beaker) { g.moveTo(44, 10); g.lineTo(56, 10); g.lineTo(56, 52); g.lineTo(70, 86); g.lineTo(30, 86); g.lineTo(44, 52); }
    else { g.moveTo(42, 10); g.lineTo(58, 10); g.lineTo(58, 82); g.lineTo(66, 86); g.lineTo(34, 86); g.lineTo(42, 82); }
    g.closePath(); g.fill(); g.stroke();
    g.fillStyle = c; g.globalAlpha = 0.45;
    if (beaker) { g.beginPath(); g.moveTo(37.6, 70); g.lineTo(62.4, 70); g.lineTo(69, 85); g.lineTo(31, 85); g.closePath(); g.fill(); }
    else g.fillRect(43, 64, 14, 21);
    g.globalAlpha = 1;
    g.strokeStyle = "rgba(220,240,255,0.8)"; g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(47, 76); g.lineTo(32, 56); g.stroke();
    g.fillStyle = "#cfe9f5"; g.beginPath(); g.moveTo(26, 52); g.lineTo(36, 48); g.lineTo(34, 56); g.closePath(); g.fill();
    g.strokeStyle = "rgba(255,255,255,0.85)"; g.lineWidth = 1.1; g.strokeRect(45.5, 22, 9, 9);
    g.strokeStyle = "#e5231b"; g.lineWidth = 1.1; g.beginPath(); g.moveTo(50.6, 20); g.lineTo(49.8, 33); g.stroke();
  },
  tray(g) {
    g.fillStyle = lin(g, 14, 40, 86, 84, [[0, "#2a2b30"], [1, "#101114"]]);
    g.beginPath(); g.roundRect(14, 40, 72, 44, 6); g.fill();
    g.strokeStyle = "#e5231b"; g.lineWidth = 1.2; g.stroke();
    g.fillStyle = "#fff7d6"; g.beginPath(); g.arc(66, 54, 8, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#ff3427"; g.font = "900 6px Unbounded, sans-serif"; g.fillText("STONE", 22, 72);
  },
};
