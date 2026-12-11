// Recipe extras for the 3D roll: solid tips (glass, olive wood, carbon), concentrate rails
// (rosin snake / live resin inside, rosin spiral outside) and the finishing toppings that sit on
// the joint (gold flakes). Paper-surface toppings (kief ring, glaze, petals, UV paint) live in
// the paper shader (paper.js) and are driven by uniforms from roll3d.js.
import * as THREE from "../vendor/three.module.min.js";
import { clamp, lerp, rng, hexToRgb } from "./util.js";

const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
const lathe = (pts, seg = 32) => {
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  g.rotateZ(-Math.PI / 2); // lathe +Y → joint +X
  return g;
};

function woodTexture() {
  // olive wood: pale honey with darker wavy streaks; the grain runs along the tip (texture v)
  const W = 64, H = 256, c = canvas(W, H), g = c.getContext("2d"), R = rng(77);
  g.fillStyle = "#d8c29a"; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 40; i++) {
    const x0 = R() * W, a = 1 + R() * 4, f = 0.01 + R() * 0.03, ph = R() * 6.28, w = 0.6 + R() * (R() < 0.2 ? 3 : 1.4);
    const dark = R() < 0.55;
    g.strokeStyle = dark ? `rgba(${110 + R() * 30},${78 + R() * 20},${44 + R() * 12},${0.25 + R() * 0.4})` : `rgba(245,232,200,${0.2 + R() * 0.25})`;
    g.lineWidth = w;
    g.beginPath();
    for (let y = 0; y <= H; y += 4) { const x = x0 + Math.sin(y * f + ph) * a + Math.sin(y * f * 3.1 + ph * 2) * a * 0.3; y ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function charcoalTexture() {
  const S = 128, c = canvas(S, S), g = c.getContext("2d"), R = rng(13);
  g.fillStyle = "#1b1b1c"; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 1400; i++) { const v = 20 + R() * 55; g.fillStyle = `rgb(${v},${v},${v + 2})`; g.fillRect(R() * S, R() * S, 1 + R() * 3, 1 + R() * 3); }
  // white acetate rim around the granules
  g.strokeStyle = "#ecebe6"; g.lineWidth = 9; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 4, 0, Math.PI * 2); g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Solid tip, local frame: mouth end at x = 0 (sticks out a little), runs to x = Lf inside the paper.
export function buildTip(kind, r, Lf) {
  const g = new THREE.Group();
  g.name = "tip-" + kind;
  if (kind === "glass") {
    // thick-walled borosilicate tube with a fire-polished lip; clear, so mostly reflections + edges
    const ri = r * 0.48, out = 1.6;
    const prof = [[ri, Lf], [r - 0.05, Lf], [r, Lf - 0.3], [r, -out + 0.5], [r - 0.2, -out + 0.08], [r - 0.6, -out], [ri + 0.35, -out], [ri, -out + 0.3], [ri, Lf]];
    const geo = lathe(prof.map(([a, b]) => [a, b]), 40);
    const mat = new THREE.MeshStandardMaterial({ color: 0xe8f4f6, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.34, envMapIntensity: 2.6, side: THREE.DoubleSide, depthWrite: false });
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = 2;
    g.add(m);
    // the bore reads as a darker core through the glass
    const core = new THREE.Mesh(lathe([[0, Lf], [ri * 0.98, Lf], [ri * 0.98, -out + 0.3], [0, -out + 0.3]], 24), new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.6, transparent: true, opacity: 0.35, depthWrite: false }));
    core.renderOrder = 1;
    g.add(core);
  } else if (kind === "wood") {
    // olive-wood mouthpiece: rounded, a little narrower at the lips, bored through
    const ri = r * 0.34, out = 4.2;
    const prof = [[ri, Lf], [r, Lf], [r, 0.4], [r * 0.97, -0.6], [r * 0.9, -out + 1.2], [r * 0.84, -out + 0.35], [r * 0.74, -out], [ri + 0.4, -out], [ri, -out + 0.25], [ri, Lf]];
    const tex = woodTexture();
    tex.repeat.set(2, 1);
    const m = new THREE.Mesh(lathe(prof, 36), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, metalness: 0, envMapIntensity: 0.8 }));
    m.castShadow = true; m.receiveShadow = true;
    g.add(m);
  } else {
    // carbon filter: white tipping paper around an acetate rim and black charcoal granules
    const out = 0.6;
    const side = new THREE.Mesh(lathe([[r, Lf], [r, -out]], 36), new THREE.MeshStandardMaterial({ color: 0xf1eee6, roughness: 0.92 }));
    side.castShadow = true; side.receiveShadow = true;
    const cap = new THREE.Mesh(new THREE.CircleGeometry(r, 36), new THREE.MeshStandardMaterial({ map: charcoalTexture(), roughness: 1 }));
    cap.rotation.y = -Math.PI / 2; cap.position.x = -out;
    g.add(side, cap);
  }
  return g;
}

// A soft rope of concentrate (rosin snake / live resin) or a rosin rail outside the joint.
// Built once as a tube of N rings; place(i, x, y, z) sets ring centres each frame. Drawn up to a
// fraction (grow) so it can be laid down progressively.
export function buildRope(color, radius, N, { gloss = 0.22, sugar = 0 } = {}) {
  const RS = 8, nV = N * RS;
  const pos = new Float32Array(nV * 3), nrm = new Float32Array(nV * 3);
  const idx = [];
  for (let i = 0; i < N - 1; i++) for (let k = 0; k < RS; k++) {
    const a = i * RS + k, b = i * RS + ((k + 1) % RS), c = a + RS, d = b + RS;
    idx.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setIndex(idx);
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("normal", new THREE.BufferAttribute(nrm, 3).setUsage(THREE.DynamicDrawUsage));
  const col = new THREE.Color(color);
  const mat = new THREE.MeshStandardMaterial({ color: col, roughness: gloss + sugar * 0.4, metalness: 0, emissive: col.clone().multiplyScalar(0.22), envMapIntensity: 1.8, transparent: true, opacity: 0.94 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
  const C = new Float32Array(N * 3), rad = new Float32Array(N).fill(radius);
  const t = new THREE.Vector3(), n = new THREE.Vector3(), b = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  return {
    mesh, N, C, rad,
    place(i, x, y, z) { C[i * 3] = x; C[i * 3 + 1] = y; C[i * 3 + 2] = z; },
    commit(grow = 1) {
      for (let i = 0; i < N; i++) {
        const i0 = Math.max(0, i - 1), i1 = Math.min(N - 1, i + 1);
        t.set(C[i1 * 3] - C[i0 * 3], C[i1 * 3 + 1] - C[i0 * 3 + 1], C[i1 * 3 + 2] - C[i0 * 3 + 2]).normalize();
        n.crossVectors(t, Math.abs(t.y) > 0.9 ? b.set(1, 0, 0) : up).normalize();
        b.crossVectors(t, n);
        // tapered, rounded ends
        const e = Math.min(i, N - 1 - i), r = rad[i] * Math.sqrt(clamp(e / 2.2, 0.15, 1));
        for (let k = 0; k < RS; k++) {
          const a = (k / RS) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
          const o = (i * RS + k) * 3;
          const nx = n.x * ca + b.x * sa, ny = n.y * ca + b.y * sa, nz = n.z * ca + b.z * sa;
          pos[o] = C[i * 3] + nx * r; pos[o + 1] = C[i * 3 + 1] + ny * r; pos[o + 2] = C[i * 3 + 2] + nz * r;
          nrm[o] = nx; nrm[o + 1] = ny; nrm[o + 2] = nz;
        }
      }
      geo.attributes.position.needsUpdate = true; geo.attributes.normal.needsUpdate = true;
      geo.setDrawRange(0, Math.round(clamp(grow, 0, 1) * (N - 1)) * RS * 6);
      mesh.visible = grow > 0.01;
    },
  };
}

// Gold leaf flakes stuck on the finished joint: tiny crinkled metallic chips on the surface.
export function buildGoldFlakes(n) {
  const geo = new THREE.PlaneGeometry(1, 1, 2, 2);
  const p = geo.attributes.position;
  const R = rng(9);
  for (let i = 0; i < p.count; i++) p.setZ(i, (R() - 0.5) * 0.35);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: 0xffd36a, metalness: 1, roughness: 0.28, envMapIntensity: 2.2, side: THREE.DoubleSide, emissive: 0x3a2a00 });
  const m = new THREE.InstancedMesh(geo, mat, n);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true;
  // per flake: u (0..1 along the body), angle, size, spin, appear delay
  const D = new Float32Array(n * 5);
  for (let i = 0; i < n; i++) D.set([R(), R() * Math.PI * 2, 0.9 + R() * 1.4, R() * 6.28, R() * 0.7], i * 5);
  return { mesh: m, D, n };
}

export const rgb01 = (hex) => hexToRgb(hex).map((v) => v / 255);
export { lerp };
