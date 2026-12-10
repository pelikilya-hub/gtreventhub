// Card crutch ("W" filter): a strip of thin card with real thickness. The first 16 mm fold
// into an accordion W, the rest rolls around it (carpet roll) into a spiral cylinder, so the
// W shows at the end. Cross-section is a 2D polyline, extruded along the joint axis.
import * as THREE from "../vendor/three.module.min.js";
import { clamp, smooth } from "./util.js";

const PW = 4.0, NP = 4, BETA = (75 * Math.PI) / 180, THK = 0.24;

// opt: {r: target outer radius (default ≈3.6 mm), spiral: plain spiral roll instead of the W}
export function createCrutch(J, cardMap, opt = {}) {
  // the W and the strip scale with the joint (pleats capped), the roll's spacing makes up the rest
  const s = opt.r ? Math.max(0.6, (opt.r - 0.46) / 3.15) : 1, sw = clamp(s, 0.7, 1.45);
  const pw = PW * sw, np = opt.spiral ? 0 : NP;
  const AW = pw * np;
  // W vertices (core frame, centred, pleats upright); a spiral starts from a tight inner coil
  const ch = pw * Math.cos(BETA), sv = (pw * Math.sin(BETA)) / 2;
  const W = [];
  if (opt.spiral) W.push([0, -1.15 * sw]);
  else for (let k = 0; k <= np; k++) W.push([(k - np / 2) * ch, k % 2 ? sv : -sv]);
  const v4 = W[W.length - 1], d4 = Math.hypot(v4[0], v4[1]), th0 = Math.atan2(v4[1], v4[0]);
  const LW = Math.min((opt.spiral ? 30 : 23.4) * s, 28), LC = AW + LW; // (must fit on the paper's far flap)
  const bump = opt.spiral ? 0 : 0.34 * sw;
  const target = opt.r || d4 + bump + (THK * LW) / (2 * Math.PI * d4) + THK / 2;
  const gap = Math.max(0.6, ((target - THK / 2 - d4 - bump) * 2 * Math.PI * d4) / (THK * LW)); // >1: a looser roll
  const rAt = (a) => d4 + bump * smooth(a / 3) + (gap * THK * a) / (2 * Math.PI * d4);
  const rBar = d4 + 0.2;
  const rOuter = rAt(LW) + THK / 2;
  const phi0 = -Math.PI / 2 - th0;
  // sample positions along the spiral/remainder part
  const NA = Math.ceil(LW / 0.35);
  const M = np * 2 + NA + 1;
  const xa = J.x0 + 0.35, xb = J.x0 + J.Lf;
  const nV = M * 8;
  const pos = new Float32Array(nV * 3), nrm = new Float32Array(nV * 3), col = new Float32Array(nV * 3), uv = new Float32Array(nV * 2);
  const idx = [];
  for (let m = 0; m < M - 1; m++) {
    const a = m * 8, b = (m + 1) * 8;
    // top (0 xa, 1 xb), bottom (2 xa, 3 xb), cap xa (4 top, 5 bot), cap xb (6 top, 7 bot)
    idx.push(a, a + 1, b, a + 1, b + 1, b);
    idx.push(a + 2, b + 2, a + 3, a + 3, b + 2, b + 3);
    idx.push(a + 4, b + 4, a + 5, a + 5, b + 4, b + 5);
    idx.push(a + 6, a + 7, b + 6, a + 7, b + 7, b + 6);
  }
  for (let m = 0; m < M; m++) for (let k = 0; k < 8; k++) {
    const c = k >= 4 ? 0.72 : 1;
    col.set([c, c * 0.98, c * 0.95], (m * 8 + k) * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setIndex(idx);
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("normal", new THREE.BufferAttribute(nrm, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  const mat = new THREE.MeshStandardMaterial({ map: cardMap, vertexColors: true, roughness: 0.82, metalness: 0, side: THREE.DoubleSide });
  // thin card: always shade the side that faces the viewer (winding flips between the flat and rolled parts)
  mat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n if (dot(normal, vViewPosition) < 0.0) normal = -normal;\n nonPerturbedNormal = normal;"); };
  mat.customProgramCacheKey = () => "card-v1";
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.name = "crutch";
  const pts = new Float32Array(M * 2), nrs = new Float32Array(M * 2), arc = new Float32Array(M);
  return { mesh, geo, W, d4, th0, LW, LC, AW, PW: pw, rAt, rBar, rOuter, phi0, M, NA, xa, xb, pts, nrs, arc, last: "" };
}

// st: {mode:'build'|'core', fold:[0..1 per pleat staggered by caller as single value], roll:0..1,
//      drop, zAxis, paperYAt(v)->y, coreC:{y,z}, coreRot}
export function updateCrutch(C, J, st) {
  const key = [st.fold, st.roll, st.drop, st.cy, st.cz, st.rot, st.lift].map((x) => (x || 0).toFixed(4)).join("|");
  if (key === C.last) return;
  C.last = key;
  const { W, M, NA, pts, nrs, arc } = C;
  const hC0 = -C.LW; // contact point at the start of the roll (relative to final centre)
  const w = C.LW * st.roll;
  // carpet-roll transform for core-frame points
  const phi = C.phi0 - w / C.rBar;
  const rC = C.rAt(w);
  let cxh = hC0 + w, cyy = rC + 0.08;
  let rot = phi;
  if (st.mode === "core") { cxh = 0; cyy = st.cy; rot = C.phi0 - C.LW / C.rBar + st.rot; }
  const co = Math.cos(rot), si = Math.sin(rot);
  let m = 0;
  const put = (h, y, nh, ny, a) => { pts[m * 2] = h; pts[m * 2 + 1] = y; nrs[m * 2] = nh; nrs[m * 2 + 1] = ny; arc[m] = a; m++; };
  if (st.mode === "core" || st.roll > 0) {
    // W part: rigid, rotated with the core
    for (let k = 0; k < W.length - 1; k++) {
      const [ax, ay] = W[k], [bx, by] = W[k + 1];
      let tx = bx - ax, ty = by - ay; const l = Math.hypot(tx, ty); tx /= l; ty /= l;
      const nx = -ty, ny = tx;
      const p = (x, y) => [cxh + x * co - y * si, cyy + x * si + y * co];
      const n = [nx * co - ny * si, nx * si + ny * co];
      const A = p(ax, ay), B = p(bx, by);
      put(A[0], A[1], n[0], n[1], k * 4); put(B[0], B[1], n[0], n[1], k * 4 + 4);
    }
  } else {
    // folding on the paper: segment angles grow from flat to their final (rotated) values
    const fin = [];
    for (let k = 0; k < W.length - 1; k++) {
      const [ax, ay] = W[k], [bx, by] = W[k + 1];
      const a = Math.atan2(by - ay, bx - ax) + C.phi0;
      fin.push(a);
    }
    const v4 = [hC0, 0.1];
    const V = [v4];
    for (let k = W.length - 2; k >= 0; k--) {
      const fk = smooth(clamp(st.fold * 4 - (W.length - 2 - k) * 0.85, 0, 1));
      let a = fin[k] * fk;
      const prev = V[0];
      V.unshift([prev[0] - Math.cos(a) * C.PW, Math.max(0.1, prev[1] - Math.sin(a) * C.PW)]);
    }
    for (let k = 0; k < V.length - 1; k++) {
      const A = V[k], B = V[k + 1];
      let tx = B[0] - A[0], ty = B[1] - A[1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      put(A[0], A[1], -ty, tx, k * 4); put(B[0], B[1], -ty, tx, k * 4 + 4);
    }
  }
  // spiral + flat remainder
  for (let i = 0; i <= NA; i++) {
    const a = (i / NA) * C.LW;
    let h, y, nh, ny;
    if (st.mode === "core" || a <= w) {
      const r = C.rAt(a), th = C.th0 + a / C.rBar;
      const lx = r * Math.cos(th), ly = r * Math.sin(th);
      h = cxh + lx * co - ly * si; y = cyy + lx * si + ly * co;
      const ox = Math.cos(th), oy = Math.sin(th);
      nh = ox * co - oy * si; ny = ox * si + oy * co;
    } else {
      // remainder lies flat on the paper ahead of the roll
      h = cxh + (a - w); y = 0.1; nh = 0; ny = 1;
      if (st.roll <= 0) { h = hC0 + a; }
    }
    put(h, y, nh, ny, C.AW + a);
  }
  // extrude to the ribbon
  const pos = C.geo.attributes.position.array, nrm = C.geo.attributes.normal.array, uv = C.geo.attributes.uv.array;
  const half = THK / 2, xa = C.xa, xb = C.xb;
  const z0 = st.mode === "core" ? st.cz : st.zAxis;
  const lift = st.drop || 0;
  for (let k = 0; k < M; k++) {
    const h = pts[k * 2], y = pts[k * 2 + 1], nh = nrs[k * 2], ny = nrs[k * 2 + 1];
    const th = h + nh * half, ty = y + ny * half + lift, bh = h - nh * half, by = y - ny * half + lift;
    const base = k * 8;
    const set = (o, x, yy, z, n0, n1, n2, u, v) => { pos[o * 3] = x; pos[o * 3 + 1] = yy; pos[o * 3 + 2] = z; nrm[o * 3] = n0; nrm[o * 3 + 1] = n1; nrm[o * 3 + 2] = n2; uv[o * 2] = u; uv[o * 2 + 1] = v; };
    const ua = arc[k] / 12;
    set(base, xa, ty, z0 + th, 0, ny, nh, ua, 0); set(base + 1, xb, ty, z0 + th, 0, ny, nh, ua, 1.4);
    set(base + 2, xa, by, z0 + bh, 0, -ny, -nh, ua, 0); set(base + 3, xb, by, z0 + bh, 0, -ny, -nh, ua, 1.4);
    set(base + 4, xa, ty, z0 + th, -1, 0, 0, ua, 0); set(base + 5, xa, by, z0 + bh, -1, 0, 0, ua, 0.02);
    set(base + 6, xb, ty, z0 + th, 1, 0, 0, ua, 1.4); set(base + 7, xb, by, z0 + bh, 1, 0, 0, ua, 1.38);
  }
  C.geo.attributes.position.needsUpdate = true;
  C.geo.attributes.normal.needsUpdate = true;
  C.geo.attributes.uv.needsUpdate = true;
}
