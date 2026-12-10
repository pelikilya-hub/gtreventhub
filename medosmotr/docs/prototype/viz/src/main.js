// Трёхмерная модель компактного корпуса терминала (вариант Б, лист 16 альбома).
// Все размеры — миллиметры. Координаты корпуса: x вправо, y вниз, z вглубь,
// начало — левый верхний угол лицевой панели, как на чертеже.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const W = 180;
const H = 135;
const D = 60;
const WALL = 3;
const POLE = 292; // высота нижней стенки корпуса над столом
const TERM_Y = POLE + H / 2;
const FONT = '"IBM Plex Sans", Inter, "DejaVu Sans", sans-serif';

// Слои разнесённого вида: на сколько деталь уходит назад от корпуса.
const L1 = -124; // экран и модули лицевой панели
const L2 = -203; // приставка, хаб, платы
const L3 = -296; // модем
const L4 = -366; // задняя крышка

const $ = (id) => document.getElementById(id);
const stage = $('stage');
const canvas = $('gl');
const pinsBox = $('pins');
const leaders = $('leaders');

// ---------------------------------------------------------------- материалы

const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, ...o });
const M = {
  body: std(0xeef0f1, { roughness: 0.52 }),
  cover: std(0xe2e5e7, { roughness: 0.6 }),
  black: std(0x17191c, { roughness: 0.42 }),
  dark: std(0x2c3136, { roughness: 0.5 }),
  glass: std(0x06080a, { roughness: 0.06 }),
  lens: std(0x2f4d6b, { roughness: 0.05, metalness: 0.7 }),
  metal: std(0xc6cbd0, { roughness: 0.28, metalness: 0.9 }),
  steel: std(0x4a5057, { roughness: 0.4, metalness: 0.7 }),
  white: std(0xf7f7f5, { roughness: 0.38 }),
  accent: std(0x0d7682, { roughness: 0.42 }),
  pcb: std(0x1b7046, { roughness: 0.7 }),
  pcbBlue: std(0x23488f, { roughness: 0.7 }),
  pcbRed: std(0xa8362e, { roughness: 0.7 }),
  pcbDark: std(0x172338, { roughness: 0.7 }),
  orange: std(0xe07a00, { roughness: 0.5 }),
  green: std(0x16894a, { roughness: 0.6 }),
  mouth: std(0xfbfbf8, { roughness: 0.3 }),
  milk: std(0xdcecf7, { roughness: 0.2, transparent: true, opacity: 0.85 }),
  fabric: std(0x3b4654, { roughness: 0.96 }),
  cable: std(0x1d2024, { roughness: 0.7 }),
  vent: std(0x0c0e10, { roughness: 0.9 }),
};

// ---------------------------------------------------------------- геометрия

/** Точка в координатах корпуса -> в локальных координатах группы терминала. */
const V = (x, y, z) => new THREE.Vector3(x - W / 2, H / 2 - y, -z);

function shadows(mesh) {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Параллелепипед: левый верхний передний угол (x, y, z) и размеры по x, y, z. */
function box(x, y, z, w, h, d, mat, r = 0) {
  const rad = Math.min(r, w / 2 - 0.01, h / 2 - 0.01, d / 2 - 0.01);
  const geo = rad > 0 ? new RoundedBoxGeometry(w, h, d, 3, rad) : new THREE.BoxGeometry(w, h, d);
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(V(x + w / 2, y + h / 2, z + d / 2));
  return shadows(m);
}

/** Цилиндр вдоль глубины: центр (cx, cy), от z0 до z1. */
function cylZ(cx, cy, z0, z1, r, mat, seg = 40) {
  const geo = new THREE.CylinderGeometry(r, r, Math.abs(z1 - z0), seg);
  geo.rotateX(Math.PI / 2);
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(V(cx, cy, (z0 + z1) / 2));
  return shadows(m);
}

/** Трубка вдоль глубины: наружный и внутренний радиус. */
function tubeZ(cx, cy, z0, z1, rOut, rIn, mat) {
  const s = new THREE.Shape();
  s.absarc(0, 0, rOut, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.absarc(0, 0, rIn, 0, Math.PI * 2, false);
  s.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(s, { depth: Math.abs(z1 - z0), bevelEnabled: false, curveSegments: 36 });
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(V(cx, cy, Math.max(z0, z1)));
  return shadows(m);
}

/** Прямоугольник со скруглёнными углами, обход против часовой стрелки. */
function rr(w, h, r, cx = 0, cy = 0, Cls = THREE.Shape) {
  const s = new Cls();
  const x = cx - w / 2;
  const y = cy - h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x + w, y + h - r);
  s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + h);
  s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x, y + r);
  s.absarc(x + r, y + r, r, Math.PI, 1.5 * Math.PI, false);
  return s;
}

function tube(points, r, mat) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  return shadows(new THREE.Mesh(new THREE.TubeGeometry(curve, 64, r, 10), mat));
}

// ---------------------------------------------------------------- текстуры

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.userData.redraw = () => {
    const g = c.getContext('2d');
    g.clearRect(0, 0, w, h);
    draw(g, w, h);
    t.needsUpdate = true;
  };
  t.userData.redraw();
  return t;
}

function rnd(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

/** Экран терминала: условный код и подсказки. Код — случайный рисунок, он не читается. */
function drawScreen(g, w, h) {
  g.fillStyle = '#14202b';
  g.fillRect(0, 0, w, h);
  g.textBaseline = 'middle';
  g.fillStyle = '#3ddc84';
  g.beginPath();
  g.arc(64, 56, 9, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#b9c7d6';
  g.font = `500 28px ${FONT}`;
  g.fillText('Терминал готов', 86, 57);
  g.textAlign = 'right';
  g.fillText('4G   07:42', w - 56, 57);
  g.textAlign = 'left';

  const q = 400;
  const qx = 60;
  const qy = 150;
  g.fillStyle = '#fff';
  roundRect(g, qx, qy, q, q, 14);
  g.fill();
  const n = 25;
  const cell = (q - 40) / n;
  const r = rnd(20261210);
  const finder = (i, j) => (i < 8 && j < 8) || (i >= n - 8 && j < 8) || (i < 8 && j >= n - 8);
  g.fillStyle = '#14202b';
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (!finder(i, j) && r() < 0.47) g.fillRect(qx + 20 + i * cell, qy + 20 + j * cell, cell + 0.5, cell + 0.5);
    }
  }
  for (const [i, j] of [
    [0, 0],
    [n - 7, 0],
    [0, n - 7],
  ]) {
    const x = qx + 20 + i * cell;
    const y = qy + 20 + j * cell;
    g.fillStyle = '#14202b';
    g.fillRect(x, y, cell * 7, cell * 7);
    g.fillStyle = '#fff';
    g.fillRect(x + cell, y + cell, cell * 5, cell * 5);
    g.fillStyle = '#14202b';
    g.fillRect(x + cell * 2, y + cell * 2, cell * 3, cell * 3);
  }

  const tx = 520;
  g.fillStyle = '#fff';
  g.font = `600 44px ${FONT}`;
  g.fillText('Осмотр перед рейсом', tx, 190);
  g.fillStyle = '#b9c7d6';
  g.font = `400 33px ${FONT}`;
  g.fillText('Наведите камеру телефона', tx, 252);
  g.fillText('на код', tx, 296);
  ['Давление', 'Температура', 'Алкотестер'].forEach((s, i) => {
    const y = 392 + i * 62;
    g.strokeStyle = '#5f7488';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(tx + 22, y, 21, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#fff';
    g.font = `600 26px ${FONT}`;
    g.textAlign = 'center';
    g.fillText(String(i + 1), tx + 22, y + 1);
    g.textAlign = 'left';
    g.font = `500 32px ${FONT}`;
    g.fillText(s, tx + 62, y + 1);
  });
}

/** Экран телефона водителя: шаг осмотра. */
function drawPhone(g, w, h) {
  g.fillStyle = '#f3f5f6';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#0d7682';
  g.fillRect(0, 0, w, 150);
  g.textBaseline = 'middle';
  g.fillStyle = '#fff';
  g.font = `600 30px ${FONT}`;
  g.fillText('Осмотр перед рейсом', 28, 96);
  g.fillStyle = '#5d666b';
  g.font = `500 24px ${FONT}`;
  g.fillText('Шаг 2 из 4', 28, 210);
  g.fillStyle = '#14181b';
  g.font = `600 50px ${FONT}`;
  g.fillText('Давление', 28, 268);
  g.fillStyle = '#39424a';
  g.font = `400 25px ${FONT}`;
  ['Наденьте манжету', 'и нажмите кнопку', 'на тонометре'].forEach((s, i) => g.fillText(s, 28, 338 + i * 36));
  for (let i = 0; i < 4; i++) {
    g.fillStyle = i < 2 ? '#0d7682' : '#cfd6d8';
    roundRect(g, 28 + i * 88, 478, 76, 10, 5);
    g.fill();
  }
  g.fillStyle = '#fff';
  roundRect(g, 28, 540, w - 56, 150, 18);
  g.fill();
  g.fillStyle = '#5d666b';
  g.font = `500 22px ${FONT}`;
  g.fillText('Идёт измерение', 52, 590);
  g.fillStyle = '#14181b';
  g.font = `600 44px ${FONT}`;
  g.fillText('…', 52, 640);
  g.fillStyle = '#0d7682';
  roundRect(g, 28, h - 124, w - 56, 76, 18);
  g.fill();
  g.fillStyle = '#fff';
  g.font = `600 28px ${FONT}`;
  g.textAlign = 'center';
  g.fillText('Дальше', w / 2, h - 85);
  g.textAlign = 'left';
}

/** Табло тонометра: прочерки вместо цифр. */
function drawLcd(g, w, h) {
  g.fillStyle = '#c5cdc0';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#2a2f2a';
  g.textBaseline = 'middle';
  [
    ['мм рт. ст.', 46],
    ['мм рт. ст.', 106],
    ['уд/мин', 166],
  ].forEach(([unit, y]) => {
    for (let i = 0; i < 3; i++) g.fillRect(118 + i * 46, y - 4, 30, 8);
    g.font = `500 15px ${FONT}`;
    g.fillText(unit, 14, y);
  });
}

/** Надписи на лицевой панели, 10 точек на миллиметр. */
function drawPrint(g) {
  g.textBaseline = 'middle';
  g.fillStyle = '#737d85';
  g.font = `600 30px ${FONT}`;
  let x = 140;
  for (const ch of 'МЕДОСМОТР') {
    g.fillText(ch, x, 125);
    x += g.measureText(ch).width + 7;
  }
  g.font = `500 25px ${FONT}`;
  g.textAlign = 'center';
  g.fillText('камера', 1545, 372);
  g.fillText('температура', 1545, 668);
  g.fillText('алкотестер', 1545, 1242);
  g.textAlign = 'left';
}

const TEX = {
  screen: canvasTex(1080, 660, drawScreen),
  phone: canvasTex(396, 852, drawPhone),
  lcd: canvasTex(280, 210, drawLcd),
  print: canvasTex(1800, 1350, drawPrint),
};

function display(tex, w, h) {
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
}

// ---------------------------------------------------------------- терминал

const term = new THREE.Group();
const movers = []; // что и куда уезжает в разнесённом виде
const parts = []; // детали с номерами позиций

function mover(obj, dx, dy, dz) {
  movers.push({ obj, base: obj.position.clone(), off: new THREE.Vector3(dx, dy, dz) });
  return obj;
}

function own(group, id) {
  group.traverse((o) => {
    if (!o.isMesh) return;
    o.material = o.material.clone();
    o.userData.part = id;
  });
}

function addPart({ id, n, name, spec, parent = term, off = [0, 0, 0], anchors, build }) {
  const g = new THREE.Group();
  g.name = id;
  const extra = build(g) || {};
  parent.add(g);
  own(g, id);
  mover(g, ...off);
  const p = {
    id,
    n,
    name,
    spec,
    group: g,
    anchors: anchors.map((a) => ({ obj: extra[a.on] || g, p: a.p, rest: Boolean(a.rest) })),
  };
  parts.push(p);
  return p;
}

// корпус: лицевая панель со стенками — одна деталь, задняя крышка снимается
const body = new THREE.Group();
let outline;
{
  const hx = (x) => x - W / 2;
  const hy = (y) => H / 2 - y;
  const circle = (x, y, r) => {
    const p = new THREE.Path();
    p.absarc(hx(x), hy(y), r, 0, Math.PI * 2, false);
    return p;
  };
  const face = rr(W, H, 10);
  face.holes.push(
    rr(110, 68, 2, hx(68.5), hy(67.5), THREE.Path), // окно экрана
    circle(154.5, 26, 6.3), // камера
    circle(154.5, 54, 4.6), // термометр
    rr(6.4, 6.4, 1.2, hx(154.5), hy(80), THREE.Path), // окно датчика света
    circle(154.5, 112, 4.6), // гнездо мундштука
    rr(56, 2, 0.99, hx(42), hy(122), THREE.Path), // прорези
    rr(56, 2, 0.99, hx(42), hy(127), THREE.Path),
  );
  const b = 0.8;
  const plate = new THREE.ExtrudeGeometry(face, {
    depth: WALL - 2 * b,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelOffset: -b,
    bevelSegments: 3,
    curveSegments: 24,
  });
  plate.translate(0, 0, -(WALL - b));
  body.add(shadows(new THREE.Mesh(plate, M.body)));

  const ring = rr(W, H, 10);
  ring.holes.push(rr(W - 2 * WALL, H - 2 * WALL, 7, 0, 0, THREE.Path));
  const walls = new THREE.ExtrudeGeometry(ring, { depth: D - WALL - 1.5, bevelEnabled: false, curveSegments: 24 });
  walls.translate(0, 0, -(D - WALL));
  body.add(shadows(new THREE.Mesh(walls, M.body)));

  body.add(tubeZ(154.5, 54, -30, 3, 6, 4.5, M.accent)); // тубус термометра
  body.add(tubeZ(154.5, 54, -1.5, 0, 8, 6, M.accent));
  body.add(tubeZ(154.5, 112, -2, 3, 7.5, 4.4, M.accent)); // гнездо мундштука
  body.add(box(151.4, 76.9, 0.6, 6.2, 6.2, 2, M.milk)); // окно датчика света
  body.add(box(12, 119, 3.05, 60, 11, 0.5, M.vent)); // подложка за прорезями
  for (let i = 0; i < 6; i++) body.add(box(34 + i * 9, -0.06, 24, 3, 0.2, 26, M.vent)); // прорези сверху

  const print = new THREE.Mesh(
    new THREE.PlaneGeometry(W, H),
    new THREE.MeshBasicMaterial({ map: TEX.print, transparent: true, depthWrite: false, toneMapped: false }),
  );
  print.position.z = 0.05;
  print.userData.decal = true;
  body.add(print);
  term.add(body);
  own(body, 'body');
  outline = new THREE.LineSegments(new THREE.EdgesGeometry(walls, 40), new THREE.LineBasicMaterial({ color: 0x6f7a82 }));
  outline.visible = false;
  body.add(outline);
}

const cover = new THREE.Group();
{
  const b = 0.8;
  const geo = new THREE.ExtrudeGeometry(rr(W, H, 10), {
    depth: WALL - 2 * b,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelOffset: -b,
    bevelSegments: 3,
    curveSegments: 24,
  });
  geo.translate(0, 0, -(D - b));
  cover.add(shadows(new THREE.Mesh(geo, M.cover)));
  for (const [x, y] of [
    [10, 10],
    [170, 10],
    [10, 125],
    [170, 125],
  ])
    cover.add(cylZ(x, y, D, D + 0.7, 2.6, M.steel, 20));
  term.add(cover);
  own(cover, 'cover');
  mover(cover, 0, 0, L4);
}

addPart({
  id: 'screen',
  n: 4,
  name: 'Экран',
  spec: 'Elecrow 5″, 121×95×13 мм',
  off: [0, 0, L1],
  anchors: [{ p: V(100, 20, 9.8) }, { p: V(68.5, 34, 2.9) }, { p: V(120, 50, 10.6) }],
  build(g) {
    g.add(box(10.5, 31, 3, 116, 73, 6, M.glass));
    g.add(box(8, 20, 9, 121, 95, 1.6, M.pcbDark));
    g.add(box(96, 26, 10.6, 15, 12, 5.4, M.metal));
    g.add(box(113, 58, 10.6, 12, 14, 5, M.metal));
    g.add(box(24, 44, 10.6, 28, 28, 2, M.black));
    const d = display(TEX.screen, 108, 66);
    d.position.copy(V(68.5, 67.5, 2.95));
    g.add(d);
  },
});

addPart({
  id: 'camera',
  n: 5,
  name: 'Камера',
  spec: 'USB, объектив в лицевой панели',
  off: [0, 0, L1],
  anchors: [{ p: V(154.5, 10, 9.8) }, { p: V(154.5, 20, -1.8) }, { p: V(160, 30, 10.6) }],
  build(g) {
    g.add(box(138.5, 10, 9, 32, 32, 1.6, M.pcb));
    g.add(cylZ(154.5, 26, -1.8, 9, 6, M.black));
    g.add(cylZ(154.5, 26, -1.95, -1.7, 3.6, M.glass));
    g.add(cylZ(154.5, 26, -2.05, -1.9, 1.7, M.lens));
    g.add(box(146, 34, 10.6, 12, 5, 3, M.white));
  },
});

addPart({
  id: 'thermo',
  n: 9,
  name: 'Термометр',
  spec: 'инфракрасный датчик за тубусом 30 мм',
  off: [0, 0, L1],
  anchors: [{ p: V(154.5, 45, 9.8) }, { p: V(154.5, 48, -26), rest: true }, { p: V(162, 54, 10.6) }],
  build(g) {
    g.add(cylZ(154.5, 54, 3.2, 9, 4.3, M.metal));
    g.add(box(138.5, 45, 9, 32, 18, 1.6, M.pcbBlue));
    g.add(box(142, 49, 10.6, 8, 10, 4, M.white));
  },
});

addPart({
  id: 'light',
  n: 11,
  name: 'Датчик освещённости',
  spec: 'за окном в лицевой панели',
  off: [0, 0, L1],
  anchors: [{ p: V(154.5, 71, 4.8) }, { p: V(154.5, 76.9, 0.6), rest: true }, { p: V(160, 80, 5.6) }],
  build(g) {
    g.add(box(142, 71, 4, 25, 18, 1.6, M.green));
    g.add(box(152.5, 78, 2.9, 4, 4, 1.1, M.black));
  },
});

addPart({
  id: 'alco',
  n: 7,
  name: 'Алкотестер',
  spec: 'модуль и гнездо одноразового мундштука',
  off: [0, 0, L1],
  anchors: [
    { p: V(154.5, 100, 11) },
    { p: V(160, 112, 19) },
    { p: V(154.5, 107.9, -20), on: 'tip' },
  ],
  build(g) {
    g.add(box(139.5, 100, 3, 30, 24, 16, M.white, 1.5));
    g.add(box(144, 103, 19, 12, 5, 2, M.black));
    const tip = new THREE.Group();
    tip.add(tubeZ(154.5, 112, -24, 3, 4.1, 3.2, M.mouth));
    g.add(tip);
    mover(tip, 0, 0, -L1 + 30);
    return { tip };
  },
});

addPart({
  id: 'box',
  n: 15,
  name: 'Приставка',
  spec: 'X96 Max+ или аналог, около 105×105×28 мм',
  off: [0, 0, L2],
  anchors: [{ p: V(98, 24, 34) }, { p: V(58, 76, 48) }, { p: V(58, 76, 20) }],
  build(g) {
    g.add(box(6, 24, 20, 105, 105, 28, M.black, 5));
    const top = new THREE.Group(); // угловые штекеры: питание, HDMI, сеть
    for (const [x, mat] of [
      [20, M.dark],
      [48, M.dark],
      [76, M.white],
    ]) {
      top.add(box(x, 14, 28, 18, 9.6, 12, mat, 1.5));
      top.add(box(x + 4, 22, 31, 10, 4, 6, M.metal));
    }
    g.add(top);
    mover(top, 0, 16, 0);
    const side = new THREE.Group(); // штекеры USB в сторону отсека
    for (const y of [52, 72]) {
      side.add(box(110, y + 1.5, 31.5, 6, 5, 4.5, M.metal));
      side.add(box(115, y, 30, 9, 8, 7.5, M.dark, 1.2));
    }
    g.add(side);
    mover(side, 14, 0, 0);
  },
});

addPart({
  id: 'hub',
  n: 13,
  name: 'USB-хаб',
  spec: 'лежит под модемом',
  off: [0, 0, L2],
  anchors: [{ p: V(158, 5, 28) }, { p: V(174, 40, 28) }, { p: V(158, 50, 22) }],
  build(g) {
    g.add(box(142, 5, 22, 32, 92, 12, M.dark, 2.5));
    for (const y of [28, 50, 72]) g.add(box(141.6, y, 25, 0.6, 13, 6, M.metal));
  },
});

addPart({
  id: 'bt',
  n: 17,
  name: 'Адаптер Bluetooth',
  spec: 'связь с тонометром',
  off: [-20, 0, L2],
  anchors: [{ p: V(130, 8, 27.5) }, { p: V(130, 15, 31.5) }, { p: V(130, 15, 24) }],
  build(g) {
    g.add(box(122, 8, 24, 16, 14, 7.5, M.black, 1.5));
    g.add(box(137.5, 9, 25.5, 4.5, 12, 4.5, M.metal));
  },
});

addPart({
  id: 'modem',
  n: 14,
  name: 'Модем 4G',
  spec: 'Huawei E3372h-320, 88×28×11,5 мм',
  off: [0, 0, L3],
  anchors: [{ p: V(158, 8, 40.75) }, { p: V(158, 46, 46.5) }, { p: V(158, 46, 35) }],
  build(g) {
    g.add(box(144, 8, 35, 28, 76, 11.5, M.white, 4));
    g.add(box(152, 83, 38.5, 12, 13, 4.5, M.metal));
    g.add(box(156.5, 16, 46.4, 3, 6, 0.3, M.green));
  },
});

addPart({
  id: 'bridge',
  n: 16,
  name: 'Мост USB – I2C',
  spec: 'термометр, датчики воздуха, света и вскрытия',
  off: [0, 0, L2],
  anchors: [{ p: V(124, 110, 24.8) }, { p: V(130, 119, 25.6) }, { p: V(130, 119, 24) }],
  build(g) {
    g.add(box(116, 110, 24, 28, 18, 1.6, M.pcbBlue));
    g.add(box(116, 114.5, 25.6, 7, 9, 3.2, M.metal));
    g.add(box(128, 116, 25.6, 6, 6, 1.2, M.black));
    g.add(box(138, 114, 25.6, 5, 9, 4, M.white));
  },
});

addPart({
  id: 'uart',
  n: 8,
  name: 'Переходник USB–UART',
  spec: 'линия к модулю алкотестера',
  off: [0, 0, L2],
  anchors: [{ p: V(166, 110, 24.8) }, { p: V(160, 119, 25.6) }, { p: V(160, 119, 24) }],
  build(g) {
    g.add(box(147, 110, 24, 26, 18, 1.6, M.pcbRed));
    g.add(box(147, 115, 25.6, 6, 8, 3, M.metal));
    g.add(box(156, 116, 25.6, 5, 5, 1.2, M.black));
    g.add(box(169.5, 111, 25.6, 2.5, 16, 6, M.black));
  },
});

addPart({
  id: 'tamper',
  n: 12,
  name: 'Датчик вскрытия',
  spec: 'концевик у задней крышки',
  off: [0, 0, -30],
  anchors: [{ p: V(14, 4, 53.5) }, { p: V(14, 7.5, 57.2) }, { p: V(14, 7.5, 50) }],
  build(g) {
    g.add(box(8, 4, 50, 12, 7, 6.4, M.orange));
    g.add(box(9, 5.2, 56.4, 10, 4.4, 0.8, M.metal));
  },
});

addPart({
  id: 'air',
  n: 10,
  name: 'Датчик воздуха',
  spec: 'снаружи, под нижней стенкой',
  off: [0, -18, 0],
  anchors: [{ p: V(28, 138, 12) }, { p: V(36, 138, 17) }, { p: V(28, 138, 22) }],
  build(g) {
    g.add(box(20, 135, 12, 16, 6, 10, M.green, 1));
    g.add(box(25, 141, 15, 6, 0.4, 4, M.white));
  },
});

// ---------------------------------------------------------------- окружение

const scene = new THREE.Scene();
term.position.set(0, TERM_Y, 0);
scene.add(term);

const stand = new THREE.Group();
{
  const base = new THREE.Mesh(new THREE.CylinderGeometry(85, 88, 8, 72), M.steel);
  base.position.set(0, 4, -30);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(10, 10, POLE - 12, 40), M.steel);
  pole.position.set(0, 8 + (POLE - 12) / 2, -30);
  const flange = new THREE.Mesh(new RoundedBoxGeometry(70, 4, 40, 2, 1.5), M.steel);
  flange.position.set(0, POLE - 2, -30);
  stand.add(shadows(base), shadows(pole), shadows(flange));
  stand.add(
    tube(
      [
        [26, POLE, -48],
        [26, POLE - 40, -58],
        [18, 70, -52],
        [34, 6, -120],
        [150, 2.4, -330],
        [330, 2.4, -520],
      ],
      2.4,
      M.cable,
    ),
  );
  scene.add(stand);
}

// тонометр: условная модель по габаритам из описания типа, 147×64×110 мм
const tonometer = new THREE.Group();
{
  const SLOPE = Math.atan2(22, 104);
  const side = new THREE.Shape(); // профиль сбоку: спереди ниже, сзади выше
  side.moveTo(-46, 0);
  side.lineTo(46, 0);
  side.quadraticCurveTo(52, 0, 52, 6);
  side.lineTo(52, 34);
  side.quadraticCurveTo(52, 40, 46, 41.3);
  side.lineTo(-46, 60.7);
  side.quadraticCurveTo(-52, 62, -52, 56);
  side.lineTo(-52, 6);
  side.quadraticCurveTo(-52, 0, -46, 0);
  const geo = new THREE.ExtrudeGeometry(side, { depth: 128, bevelEnabled: true, bevelThickness: 6, bevelSize: 5, bevelOffset: -5, bevelSegments: 4, curveSegments: 10 });
  geo.rotateY(-Math.PI / 2);
  geo.translate(64, 0, 0);
  const unit = new THREE.Group();
  unit.add(shadows(new THREE.Mesh(geo, M.white)));
  const onSlope = (obj, x, z, lift) => {
    const y = 40 + ((52 - z) / 104) * 22;
    obj.position.set(x, y + lift * Math.cos(SLOPE), z + lift * Math.sin(SLOPE));
    return obj;
  };
  const lcd = display(TEX.lcd, 62, 46);
  lcd.rotation.x = -(Math.PI / 2 - SLOPE);
  unit.add(onSlope(lcd, -24, 0, 0.5));
  const frame = new THREE.Mesh(new THREE.BoxGeometry(68, 0.6, 52), M.dark);
  frame.rotation.x = SLOPE;
  unit.add(onSlope(frame, -24, 0, 0.1));
  const button = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 2.4, 40), M.accent);
  button.rotation.x = SLOPE;
  unit.add(shadows(onSlope(button, 38, 8, 1)));
  unit.rotation.y = 0.24;
  tonometer.add(unit);

  const ring = new THREE.Shape();
  ring.absarc(0, 0, 52, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.absarc(0, 0, 45, 0, Math.PI * 2, false);
  ring.holes.push(hole);
  const cuffGeo = new THREE.ExtrudeGeometry(ring, { depth: 128, bevelEnabled: true, bevelThickness: 3, bevelSize: 2, bevelOffset: -2, bevelSegments: 3, curveSegments: 48 });
  cuffGeo.translate(0, 0, -64);
  const cuff = new THREE.Mesh(cuffGeo, M.fabric);
  cuff.rotation.y = 0.9;
  cuff.position.set(-150, 52, -120);
  tonometer.add(shadows(cuff));
  tonometer.add(
    tube(
      [
        [-66, 18, -14],
        [-100, 6, -30],
        [-128, 4, -62],
        [-120, 8, -92],
        [-108, 20, -104],
      ],
      3,
      M.dark,
    ),
  );
  tonometer.position.set(-200, 0, 78);
  scene.add(tonometer);
  own(tonometer, 'tonometer');
  parts.push({
    id: 'tonometer',
    n: 6,
    name: 'Тонометр',
    spec: 'A&D UA-911BT-C, стоит отдельно, связь по Bluetooth',
    group: tonometer,
    anchors: [{ obj: tonometer, p: new THREE.Vector3(10, 58, -36), rest: false }],
  });
}

// телефон водителя — для масштаба, 150×72×8 мм
const phone = new THREE.Group();
{
  const slab = new THREE.Mesh(new RoundedBoxGeometry(72, 150, 8, 4, 3.6), M.black);
  phone.add(shadows(slab));
  const d = display(TEX.phone, 66, 142);
  d.position.z = 4.06;
  phone.add(d);
  phone.rotation.order = 'YXZ';
  scene.add(phone);
}

// габариты для сравнения: зарегистрированный терминал и прежний эскиз
const ghosts = new THREE.Group();
function ghost(w, h, d, x) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const m = new THREE.Mesh(geo, std(0xaab2b9, { roughness: 0.9, transparent: true, opacity: 0.34, depthWrite: false }));
  m.position.set(x, h / 2, -d / 2);
  m.castShadow = true;
  const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x59636c }));
  e.position.copy(m.position);
  ghosts.add(m, e);
}
ghost(444, 501, 239, -470);
ghost(240, 300, 110, -70);
scene.add(ghosts);
const SIZE_X = 190; // где стоит компактный корпус в сравнении
const tags = [
  { view: 'size', p: new THREE.Vector3(-470, 501, -40), title: '«Медикон» М5', text: '444×501×239 мм, 13 кг' },
  { view: 'size', p: new THREE.Vector3(-70, 300, -20), title: 'Эскиз с листа 8', text: '240×300×110 мм' },
  { view: 'size', p: new THREE.Vector3(SIZE_X, H + 6, -10), title: 'Компактный корпус', text: '180×135×60 мм' },
  { view: 'size', below: true, p: new THREE.Vector3(SIZE_X + 215, 0, 0), title: 'Телефон', text: '150×72 мм' },
  { view: 'set', p: new THREE.Vector3(0, TERM_Y + H / 2 + 4, -30), title: 'Терминал', text: '180×135×60 мм, на стойке' },
  { view: 'set', below: true, p: new THREE.Vector3(-188, 0, 140), title: 'Тонометр', text: 'отдельно, связь по Bluetooth' },
  { view: 'set', below: true, p: new THREE.Vector3(104, 0, 212), title: 'Телефон водителя', text: 'ведёт осмотр по шагам' },
];

const floor = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.ShadowMaterial({ opacity: 0.2 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

// ---------------------------------------------------------------- свет и рендер

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
} catch (e) {
  $('nogl').hidden = false;
  throw e;
}
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 0.94;

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.58;

const key = new THREE.DirectionalLight(0xffffff, 2.3);
key.position.set(520, 1250, 900);
key.target.position.set(-80, 150, -120);
key.castShadow = true;
key.shadow.mapSize.set(4096, 4096);
Object.assign(key.shadow.camera, { left: -900, right: 900, top: 900, bottom: -900, near: 200, far: 3400 });
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.6;
key.shadow.radius = 5;
scene.add(key, key.target);
const fill = new THREE.DirectionalLight(0xdfe9ff, 0.55);
fill.position.set(-700, 380, -500);
scene.add(fill);

const camera = new THREE.PerspectiveCamera(28, 1.5, 20, 12000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.09;
controls.minDistance = 160;
controls.maxDistance = 4200;
controls.maxPolarAngle = Math.PI * 0.56;

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function paintBackground() {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 512;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, cssVar('--stage-top') || '#f3f4f1');
  grad.addColorStop(1, cssVar('--stage-bottom') || '#d9ddd8');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (scene.background) scene.background.dispose();
  scene.background = t;
  floor.material.opacity = Number(cssVar('--shadow')) || 0.2;
  invalidate();
}

// ---------------------------------------------------------------- виды

const VIEWS = {
  hero: { target: [2, TERM_Y - 34, -8], az: 31, el: 8, dist: 560, t: 0, xray: false, pins: false, show: 'solo' },
  set: { target: [-40, 186, 40], az: 21, el: 12, dist: 1420, t: 0, xray: false, pins: false, show: 'desk' },
  inside: { target: [0, TERM_Y - 2, -30], az: 148, el: 27, dist: 520, t: 0, xray: true, pins: true, show: 'none' },
  parts: { target: [0, TERM_Y - 2, -196], az: 64, el: 17, dist: 960, t: 1, xray: false, pins: true, show: 'none' },
  size: { target: [-128, 228, -80], az: 15, el: 8, dist: 2280, t: 0, xray: false, pins: false, show: 'size' },
};

const state = { view: 'hero', t: 0, xray: false, pins: false, selected: null, hover: null };
let anim = null;
let dirty = true;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

function invalidate() {
  dirty = true;
}

/** Сколько сцены сверху и снизу занято заголовком и панелью кнопок. */
function insets() {
  if (document.documentElement.classList.contains('shot')) return { top: 0, bottom: 0 };
  const h = stage.clientHeight;
  const head = document.querySelector('.head');
  const bar = document.querySelector('.bar');
  return {
    top: Math.min(h * 0.3, head.offsetTop + head.offsetHeight),
    bottom: Math.min(h * 0.4, h - bar.offsetTop),
  };
}

function camPose(v) {
  const { top, bottom } = insets();
  const h = Math.max(1, stage.clientHeight);
  const free = Math.max(120, h - top - bottom);
  const aspect = stage.clientWidth / free;
  const dist = (v.dist * Math.max(1, Math.pow(1.5 / aspect, 0.92)) * h) / free;
  const az = THREE.MathUtils.degToRad(v.az);
  const el = THREE.MathUtils.degToRad(v.el);
  const target = new THREE.Vector3(...v.target);
  const pos = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(dist).add(target);
  return { pos, target };
}

function applyExplode(t) {
  state.t = t;
  for (const m of movers) m.obj.position.copy(m.base).addScaledVector(m.off, t);
  invalidate();
}

function applyXray(on) {
  state.xray = on;
  cover.visible = !on;
  outline.visible = on;
  body.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    if (m.userData.opacity === undefined) {
      m.userData.opacity = m.opacity;
      m.userData.transparent = m.transparent;
      m.userData.depthWrite = m.depthWrite;
    }
    m.transparent = on || m.userData.transparent;
    m.opacity = on ? (o.userData.decal ? 0.4 : 0.26 * m.userData.opacity) : m.userData.opacity;
    m.depthWrite = on ? false : m.userData.depthWrite;
    o.castShadow = !on && !o.userData.decal;
    m.needsUpdate = true;
  });
  invalidate();
}

function applyShow(mode) {
  const desk = mode === 'desk';
  const size = mode === 'size';
  stand.visible = desk || mode === 'solo';
  tonometer.visible = desk;
  phone.visible = desk || size;
  ghosts.visible = size;
  floor.visible = mode !== 'none';
  if (size) {
    term.position.set(SIZE_X, H / 2 + 6, 0);
    phone.position.set(SIZE_X + 215, 75, -4);
    phone.rotation.set(0, 0, 0);
  } else {
    term.position.set(0, TERM_Y, 0);
    phone.position.set(132, 4, 140);
    phone.rotation.set(-Math.PI / 2, -0.38, 0);
  }
  invalidate();
}

function syncUi() {
  document.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === state.view)));
  $('explode').value = String(Math.round(state.t * 100));
  $('pinsToggle').checked = state.pins;
  $('xrayToggle').checked = state.xray;
  const size = state.view === 'size';
  $('explode').disabled = size;
  $('xrayToggle').disabled = size;
}

function setView(name, instant = false) {
  const v = VIEWS[name];
  if (!v) return;
  state.view = name;
  state.pins = v.pins;
  applyShow(v.show);
  applyXray(v.xray);
  const to = camPose(v);
  if (instant || reduced) {
    anim = null;
    camera.position.copy(to.pos);
    controls.target.copy(to.target);
    applyExplode(v.t);
  } else {
    anim = { t0: performance.now(), dur: 700, p0: camera.position.clone(), p1: to.pos, q0: controls.target.clone(), q1: to.target, e0: state.t, e1: v.t };
  }
  syncUi();
  invalidate();
}

// ---------------------------------------------------------------- выноски

const ray = new THREE.Raycaster();
const tmp = new THREE.Vector3();
const pinEls = new Map();
const tagEls = tags.map((t) => {
  const el = document.createElement('div');
  el.className = 'tag';
  el.innerHTML = `<b>${t.title}</b><span>${t.text}</span>`;
  pinsBox.append(el);
  return el;
});

function occluders() {
  const list = [];
  scene.traverse((o) => {
    if (!o.isMesh || o.userData.decal || o === floor) return;
    let p = o;
    while (p) {
      if (!p.visible) return;
      p = p.parent;
    }
    if (o.material.transparent && o.material.opacity < 0.5) return;
    list.push(o);
  });
  return list;
}

function visibleAnchor(part, meshes) {
  let p = part.group;
  while (p) {
    if (!p.visible) return null;
    p = p.parent;
  }
  for (const a of part.anchors) {
    if (a.rest && state.t > 0.04) continue;
    a.obj.localToWorld(tmp.copy(a.p));
    const world = tmp.clone();
    const dir = world.clone().sub(camera.position);
    const dist = dir.length();
    ray.set(camera.position, dir.normalize());
    ray.far = dist - 0.9;
    if (ray.intersectObjects(meshes, false).length === 0) return world;
  }
  return null;
}

function project(world) {
  const v = world.clone().project(camera);
  return { x: (v.x * 0.5 + 0.5) * stage.clientWidth, y: (-v.y * 0.5 + 0.5) * stage.clientHeight, z: v.z };
}

function spread(items, gap, lo, hi) {
  items.sort((p, q) => p.a.x - q.a.x);
  for (const s of items) s.x = s.a.x;
  for (let k = 0; k < 40; k++) {
    let moved = false;
    for (let i = 0; i + 1 < items.length; i++) {
      const d = items[i + 1].x - items[i].x;
      if (d >= gap) continue;
      items[i].x -= (gap - d) / 2;
      items[i + 1].x += (gap - d) / 2;
      moved = true;
    }
    if (!moved) break;
  }
  if (!items.length) return;
  items[0].x = Math.max(lo, items[0].x);
  for (let i = 1; i < items.length; i++) items[i].x = Math.max(items[i].x, items[i - 1].x + gap);
  const last = items.length - 1;
  items[last].x = Math.min(hi, items[last].x);
  for (let i = last - 1; i >= 0; i--) items[i].x = Math.min(items[i].x, items[i + 1].x - gap);
}

const bounds = new THREE.Box3();

function layoutPins() {
  const w = stage.clientWidth;
  const h = stage.clientHeight;
  const shot = document.documentElement.classList.contains('shot');
  const gap = shot ? 40 : 32;
  const lift = shot ? 44 : 34;
  const edge = shot ? 24 : 20;
  tags.forEach((t, i) => {
    const s = project(t.p);
    tagEls[i].hidden = t.view !== state.view;
    tagEls[i].style.transform = t.below
      ? `translate(-50%, 0) translate(${s.x}px, ${s.y + 12}px)`
      : `translate(-50%, -100%) translate(${s.x}px, ${s.y - 12}px)`;
  });

  const shown = [];
  if (state.pins && state.view !== 'size') {
    const meshes = occluders();
    for (const part of parts) {
      const world = visibleAnchor(part, meshes);
      if (!world) continue;
      const a = project(world);
      if (a.z > 1 || a.x < 0 || a.x > w || a.y < 0 || a.y > h) continue;
      shown.push({ part, a, x: a.x, y: a.y - lift });
    }
    // рамка терминала на экране: номера встают над ней и под ней
    bounds.setFromObject(term);
    let top = Infinity;
    let bottom = -Infinity;
    for (const x of [bounds.min.x, bounds.max.x]) {
      for (const y of [bounds.min.y, bounds.max.y]) {
        for (const z of [bounds.min.z, bounds.max.z]) {
          const s = project(tmp.set(x, y, z));
          top = Math.min(top, s.y);
          bottom = Math.max(bottom, s.y);
        }
      }
    }
    const mid = (top + bottom) / 2;
    const free = insets();
    const clampY = (y) => Math.min(h - free.bottom - edge, Math.max(free.top + edge, y));
    const rows = { top: [], bottom: [], own: [] };
    for (const s of shown) {
      if (s.part.group.parent !== term) rows.own.push(s);
      else if (s.a.y <= mid) rows.top.push(s);
      else rows.bottom.push(s);
    }
    for (const s of rows.top) s.y = clampY(top - lift * 0.75);
    for (const s of rows.bottom) s.y = clampY(bottom + lift * 0.75);
    for (const s of rows.own) s.y = clampY(s.a.y - lift);
    spread(rows.top, gap, edge, w - edge);
    spread(rows.bottom, gap, edge, w - edge);
  }

  const live = new Set(shown.map((s) => s.part.id));
  for (const [id, el] of pinEls) el.hidden = !live.has(id);
  let lines = '';
  for (const s of shown) {
    const el = pinEls.get(s.part.id);
    el.style.transform = `translate(-50%, -50%) translate(${s.x}px, ${s.y}px)`;
    lines += `<line x1="${s.a.x.toFixed(1)}" y1="${s.a.y.toFixed(1)}" x2="${s.x.toFixed(1)}" y2="${s.y.toFixed(1)}"/>`;
    lines += `<circle cx="${s.a.x.toFixed(1)}" cy="${s.a.y.toFixed(1)}" r="2.4"/>`;
  }
  leaders.setAttribute('viewBox', `0 0 ${w} ${h}`);
  leaders.innerHTML = lines;
}

function setHighlight() {
  const id = state.hover || state.selected;
  for (const part of parts) {
    const on = part.id === id;
    part.group.traverse((o) => {
      if (!o.isMesh || !o.material.emissive || o.userData.part !== part.id) return;
      o.material.emissive.set(on ? 0x18a7b8 : 0x000000);
      o.material.emissiveIntensity = on ? 0.55 : 1;
    });
    pinEls.get(part.id)?.classList.toggle('on', on);
    document.querySelector(`[data-part="${part.id}"]`)?.classList.toggle('on', on);
  }
  invalidate();
}

function buildLegend() {
  const list = $('partsList');
  const sorted = [...parts].sort((a, b) => a.n - b.n);
  for (const part of sorted) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.part = part.id;
    b.innerHTML = `<span class="num">${part.n}</span><span class="what"><b>${part.name}</b><span>${part.spec}</span></span>`;
    b.addEventListener('pointerenter', () => {
      state.hover = part.id;
      setHighlight();
    });
    b.addEventListener('pointerleave', () => {
      state.hover = null;
      setHighlight();
    });
    b.addEventListener('focus', () => {
      state.hover = part.id;
      setHighlight();
    });
    b.addEventListener('blur', () => {
      state.hover = null;
      setHighlight();
    });
    b.addEventListener('click', () => {
      state.selected = state.selected === part.id ? null : part.id;
      setHighlight();
    });
    li.append(b);
    list.append(li);

    const pin = document.createElement('button');
    pin.type = 'button';
    pin.className = 'pin';
    pin.textContent = String(part.n);
    pin.title = `${part.name}: ${part.spec}`;
    pin.setAttribute('aria-label', `Позиция ${part.n}: ${part.name}`);
    pin.hidden = true;
    pin.addEventListener('click', () => {
      state.selected = state.selected === part.id ? null : part.id;
      setHighlight();
    });
    pinsBox.append(pin);
    pinEls.set(part.id, pin);
  }
}

// ---------------------------------------------------------------- цикл

function resize() {
  const w = stage.clientWidth;
  const h = stage.clientHeight;
  if (!w || !h) return;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h, false);
  const { top, bottom } = insets();
  camera.aspect = w / h;
  camera.setViewOffset(w, h, 0, -(top - bottom) / 2, w, h); // модель — в свободной от кнопок части
  camera.updateProjectionMatrix();
  invalidate();
}

function frame(now) {
  if (anim) {
    const k = Math.min(1, (now - anim.t0) / anim.dur);
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    camera.position.lerpVectors(anim.p0, anim.p1, e);
    controls.target.lerpVectors(anim.q0, anim.q1, e);
    applyExplode(anim.e0 + (anim.e1 - anim.e0) * e);
    if (k >= 1) anim = null;
    syncUi();
    dirty = true;
  }
  if (controls.update()) dirty = true;
  if (dirty) {
    dirty = false;
    renderer.render(scene, camera);
    layoutPins();
  }
  requestAnimationFrame(frame);
}

function bind() {
  document.querySelectorAll('[data-view]').forEach((b) =>
    b.addEventListener('click', () => {
      setView(b.dataset.view);
      try {
        history.replaceState(null, '', `#${b.dataset.view}`);
      } catch (e) {
        /* в рамке без истории адрес не меняем */
      }
    }),
  );
  $('explode').addEventListener('input', (e) => {
    anim = null;
    applyExplode(Number(e.target.value) / 100);
  });
  $('pinsToggle').addEventListener('change', (e) => {
    state.pins = e.target.checked;
    invalidate();
  });
  $('xrayToggle').addEventListener('change', (e) => applyXray(e.target.checked));
  controls.addEventListener('start', () => {
    anim = null;
  });
  new ResizeObserver(resize).observe(stage);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', paintBackground);
  new MutationObserver(paintBackground).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  addEventListener('hashchange', () => setView(location.hash.slice(1)));
}

buildLegend();
bind();
resize();
paintBackground();
setView(VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'hero', true);
requestAnimationFrame(frame);

const fontsReady = (document.fonts ? Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 2500))]) : Promise.resolve()).then(() => {
  Object.values(TEX).forEach((t) => t.userData.redraw());
  invalidate();
});

/** Для сборки картинок: поставить вид без анимации и дождаться кадра. */
window.viz = {
  ready: fontsReady,
  views: Object.keys(VIEWS),
  async shot(name, opts = {}) {
    document.documentElement.classList.add('shot');
    await fontsReady;
    resize();
    setView(name, true);
    if (opts.pins !== undefined) state.pins = opts.pins;
    controls.update();
    renderer.render(scene, camera);
    layoutPins();
    dirty = false;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  },
};
