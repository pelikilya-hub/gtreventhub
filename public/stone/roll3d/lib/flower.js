// Ground flower: photo-sampled atlas, irregular particle geometries, a realistic grind
// fraction, heightfield deposition into a cone-shaped pile and per-frame placement
// (grinder chamber → ballistic fall → pile → taco squeeze → packed cone core).
import * as THREE from "../vendor/three.module.min.js";
import { rng, gauss, clamp, lerp, smooth, hexToRgb, composeInto, qmul } from "./util.js";

// ——— tiny 3D value noise for displacement ———
function noise3f(seed) {
  const R = rng(seed), T = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) T[i] = R();
  const h = (x, y, z) => T[((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) & 1023];
  return (x, y, z) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const xf = x - xi, yf = y - yi, zf = z - zi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
    const l = (a, b, t) => a + (b - a) * t;
    return l(
      l(l(h(xi, yi, zi), h(xi + 1, yi, zi), u), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
      l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v), w);
  };
}

// Lumpy cluster: nBlobs displaced icospheres, smooth normals (per blob), per-face planar UVs.
// Normalised to bounding radius ≈ 0.5 so instance scale = particle size in mm.
function clusterGeometry(seed, nBlobs, detail, { flat = 1, spread = 1, rough = 0.32 } = {}) {
  const R = rng(seed), N3 = noise3f(seed * 7 + 1);
  const pos = [], nrm = [], uvs = [];
  let maxR = 0;
  const blobs = [];
  for (let b = 0; b < nBlobs; b++) {
    const rad = b === 0 ? 0.5 : 0.24 + R() * 0.2;
    let cx = 0, cy = 0, cz = 0;
    if (b > 0) {
      const th = R() * Math.PI * 2, ph = Math.acos(2 * R() - 1), d = (0.42 + R() * 0.2) * spread;
      cx = Math.sin(ph) * Math.cos(th) * d; cy = Math.cos(ph) * d * 0.8; cz = Math.sin(ph) * Math.sin(th) * d;
    }
    const ico = new THREE.IcosahedronGeometry(1, detail);
    const p = ico.attributes.position.array;
    const out = new Float32Array(p.length);
    const off = R() * 50;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i], y = p[i + 1], z = p[i + 2];
      const d = 1 + rough * (N3(x * 1.7 + off, y * 1.7, z * 1.7) - 0.5) * 2 + rough * 0.5 * (N3(x * 4 + off, y * 4 + 9, z * 4) - 0.5) * 2;
      out[i] = cx + x * rad * d; out[i + 1] = (cy + y * rad * d) * flat; out[i + 2] = cz + z * rad * d;
      maxR = Math.max(maxR, Math.hypot(out[i], out[i + 1], out[i + 2]));
    }
    blobs.push(out);
    ico.dispose();
  }
  const sc = 0.5 / maxR;
  for (const out of blobs) {
    for (let i = 0; i < out.length; i++) out[i] *= sc;
    // smooth normals by position key within the blob
    const acc = new Map();
    const fn = new Float32Array(out.length);
    for (let f = 0; f < out.length; f += 9) {
      const ax = out[f + 3] - out[f], ay = out[f + 4] - out[f + 1], az = out[f + 5] - out[f + 2];
      const bx = out[f + 6] - out[f], by = out[f + 7] - out[f + 1], bz = out[f + 8] - out[f + 2];
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      for (let k = 0; k < 3; k++) {
        const o = f + k * 3, key = `${Math.round(out[o] * 1e4)},${Math.round(out[o + 1] * 1e4)},${Math.round(out[o + 2] * 1e4)}`;
        const a = acc.get(key);
        if (a) { a[0] += nx; a[1] += ny; a[2] += nz; } else acc.set(key, [nx, ny, nz]);
      }
      fn[f] = nx; fn[f + 1] = ny; fn[f + 2] = nz;
    }
    for (let f = 0; f < out.length; f += 9) {
      // per-face planar projection on the dominant axis
      const nx = Math.abs(fn[f]), ny = Math.abs(fn[f + 1]), nz = Math.abs(fn[f + 2]);
      const ax = nx > ny && nx > nz ? 0 : ny > nz ? 1 : 2;
      for (let k = 0; k < 3; k++) {
        const o = f + k * 3, key = `${Math.round(out[o] * 1e4)},${Math.round(out[o + 1] * 1e4)},${Math.round(out[o + 2] * 1e4)}`;
        const a = acc.get(key), l = Math.hypot(a[0], a[1], a[2]) || 1;
        pos.push(out[o], out[o + 1], out[o + 2]);
        nrm.push(a[0] / l, a[1] / l, a[2] / l);
        const P = [out[o], out[o + 1], out[o + 2]];
        const u = P[(ax + 1) % 3], v = P[(ax + 2) % 3];
        uvs.push(clamp(u + 0.5 + (ax === 1 ? 0.13 : 0), 0, 1), clamp(v + 0.5 + (ax === 2 ? -0.11 : 0), 0, 1));
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.computeBoundingSphere();
  return g;
}

function pistilGeometry(seed) {
  const R = rng(seed);
  const pts = [];
  let x = 0, y = 0, z = 0, a = 0, b = 0;
  for (let i = 0; i < 5; i++) {
    pts.push(new THREE.Vector3(x, y, z));
    a += (R() - 0.5) * 1.6; b += (R() - 0.3) * 0.9;
    x += 0.5 * Math.cos(b) * Math.cos(a) + 0.08; y += 0.5 * Math.sin(b); z += 0.5 * Math.cos(b) * Math.sin(a);
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const g = new THREE.TubeGeometry(curve, 10, 0.12, 3, false);
  // taper to a fine tip
  const p = g.attributes.position.array, uv = g.attributes.uv.array;
  const cp = new THREE.Vector3();
  for (let i = 0, j = 0; i < p.length; i += 3, j += 2) {
    const t = uv[j];
    curve.getPointAt(Math.min(1, t), cp);
    const k = 1 - 0.75 * t;
    p[i] = cp.x + (p[i] - cp.x) * k; p[i + 1] = cp.y + (p[i + 1] - cp.y) * k; p[i + 2] = cp.z + (p[i + 2] - cp.z) * k;
  }
  // length ≈ 2.2 → normalise to 1
  g.scale(0.45, 0.45, 0.45);
  g.computeVertexNormals();
  return g;
}

// ——— photo atlas ———
const ATLAS_N = 8, TILE = 128;
async function loadImage(url) {
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  await img.decode();
  return img;
}
function gradeTile(d) {
  // ground flower shows the frosty, lighter inside of the bud: lift + slight warm/yellow shift
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
    // (the warm key + ACES already push yellow, so the grade leans cool-green and frosty)
    // de-light: the photo's own deep shadows would double up with the rendered ones
    r = 0.14 + 0.86 * r; g = 0.14 + 0.86 * g; b = 0.12 + 0.88 * b;
    r = Math.pow(r, 0.82) * 0.98; g = Math.pow(g, 0.82) * 1.08; b = Math.pow(b, 0.82) * 1.02;
    const l = (r + g + b) / 3;
    r = l + (r - l) * 1.04; g = l + (g - l) * 1.04; b = l + (b - l) * 1.04;
    // trichome frost: a pale grey-green veil over the brighter parts
    const fr = clamp((l - 0.35) * 0.6, 0, 0.16);
    r += (0.78 - r) * fr; g += (0.84 - g) * fr; b += (0.74 - b) * fr;
    d[i] = clamp(r * 255, 0, 255); d[i + 1] = clamp(g * 255, 0, 255); d[i + 2] = clamp(b * 255, 0, 255);
  }
}
function syntheticTile(g, x0, y0, st, R) {
  const bud = st ? st.bud : { pistil: "#e58a2b", frost: 0.7, purple: 0.1 };
  const base = st ? hexToRgb(st.mix) : [110, 130, 70];
  const pis = hexToRgb(bud.pistil);
  g.fillStyle = `rgb(${base.map((v) => v * 0.55).join(",")})`; g.fillRect(x0, y0, TILE, TILE);
  for (let i = 0; i < 260; i++) {
    const k = 0.6 + R() * 0.8, s = 4 + R() * 14;
    g.fillStyle = `rgba(${base.map((v) => clamp(v * k, 0, 255) | 0).join(",")},0.8)`;
    g.beginPath(); g.ellipse(x0 + R() * TILE, y0 + R() * TILE, s, s * (0.5 + R() * 0.5), R() * 3, 0, 7); g.fill();
  }
  for (let i = 0; i < 40; i++) {
    g.strokeStyle = `rgba(${pis.join(",")},0.8)`; g.lineWidth = 1 + R();
    const x = x0 + R() * TILE, y = y0 + R() * TILE;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + (R() - 0.5) * 20, y + (R() - 0.5) * 20, x + (R() - 0.5) * 26, y + (R() - 0.5) * 26); g.stroke();
  }
  for (let i = 0; i < 500 * bud.frost; i++) { g.fillStyle = "rgba(240,240,225,0.6)"; g.fillRect(x0 + R() * TILE, y0 + R() * TILE, 1.5, 1.5); }
}
// photos: [{st, url, w}] → atlas canvas texture + tile lists per strain
export async function buildAtlas(entries, seed = 5) {
  const c = document.createElement("canvas");
  c.width = c.height = ATLAS_N * TILE;
  const g = c.getContext("2d", { willReadFrequently: true });
  const R = rng(seed);
  const per = Math.floor((ATLAS_N * ATLAS_N) / entries.length);
  const lists = [];
  const avg = [];
  for (let e = 0; e < entries.length; e++) {
    const ent = entries[e], list = [];
    let img = null;
    if (ent.url) { try { img = await loadImage(ent.url); } catch { img = null; } }
    let mask = null, S = 0, mW = 0, src = null;
    if (img) {
      S = Math.min(img.naturalWidth, img.naturalHeight);
      src = document.createElement("canvas"); src.width = src.height = 720;
      const sg = src.getContext("2d", { willReadFrequently: true });
      sg.drawImage(img, (img.naturalWidth - S) / 2, (img.naturalHeight - S) / 2, S, S, 0, 0, 720, 720);
      const px = sg.getImageData(0, 0, 720, 720).data;
      mW = 90; mask = new Uint8Array(mW * mW);
      for (let y = 0; y < mW; y++) for (let x = 0; x < mW; x++) {
        let s = 0, gg = 0, bb = 0;
        for (let yy = 0; yy < 8; yy += 2) for (let xx = 0; xx < 8; xx += 2) { const i = ((y * 8 + yy) * 720 + x * 8 + xx) * 4; s += px[i] + px[i + 1] + px[i + 2]; gg += px[i + 1]; bb += px[i + 2]; }
        mask[y * mW + x] = s / 16 / 3 > 52 && gg > bb * 1.05 ? 1 : 0;
      }
    }
    let sr = 0, sgc = 0, sb = 0, sn = 0;
    for (let k = 0; k < per; k++) {
      const ti = e * per + k, tx = (ti % ATLAS_N) * TILE, ty = Math.floor(ti / ATLAS_N) * TILE;
      let ok = false;
      if (img) {
        const C = 104 + Math.floor(R() * 40); // crop size in 720px space
        for (let tries = 0; tries < 160 && !ok; tries++) {
          const cx = C / 2 + R() * (720 - C), cy = C / 2 + R() * (720 - C);
          let good = 0, tot = 0;
          for (let y = Math.floor((cy - C / 2) / 8); y < Math.ceil((cy + C / 2) / 8); y++) for (let x = Math.floor((cx - C / 2) / 8); x < Math.ceil((cx + C / 2) / 8); x++) { tot++; good += mask[y * mW + x] || 0; }
          if (good / tot < 0.94) continue;
          g.save();
          g.translate(tx + TILE / 2, ty + TILE / 2);
          g.rotate(Math.floor(R() * 4) * Math.PI / 2);
          if (R() < 0.5) g.scale(-1, 1);
          g.drawImage(src, cx - C / 2, cy - C / 2, C, C, -TILE / 2, -TILE / 2, TILE, TILE);
          g.restore();
          ok = true;
        }
      }
      if (!ok) syntheticTile(g, tx, ty, ent.st, R);
      const id = g.getImageData(tx, ty, TILE, TILE);
      if (ok) gradeTile(id.data);
      g.putImageData(id, tx, ty);
      for (let i = 0; i < id.data.length; i += 64) { sr += id.data[i]; sgc += id.data[i + 1]; sb += id.data[i + 2]; sn++; }
      list.push(ti);
    }
    lists.push(list);
    avg.push([sr / sn, sgc / sn, sb / sn]);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return { tex, lists, avg, canvas: c };
}
// average palette from a photo region (for kief colours)
export async function samplePalette(url, n = 24, seed = 3) {
  const out = [];
  try {
    const img = await loadImage(url);
    const c = document.createElement("canvas"); c.width = c.height = 64;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(img, img.naturalWidth * 0.25, img.naturalHeight * 0.2, img.naturalWidth * 0.5, img.naturalHeight * 0.5, 0, 0, 64, 64);
    const d = g.getImageData(0, 0, 64, 64).data, R = rng(seed);
    for (let i = 0; i < n; i++) { const k = (Math.floor(R() * 4096)) * 4; out.push([d[k] / 255, d[k + 1] / 255, d[k + 2] / 255]); }
  } catch { for (let i = 0; i < n; i++) out.push([0.85, 0.72, 0.38]); }
  return out;
}

// ——— material with atlas tiles + trichome glints ———
export function flowerMaterial(atlas, uniforms) {
  const m = new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.74, metalness: 0, envMapIntensity: 0.8 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.uniforms.uKeyDir = uniforms.uKeyDir;
    sh.uniforms.uGlint = uniforms.uGlint;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\nattribute float aTile;\nvarying vec3 vLoc;\nvarying float vSeed;`)
      .replace("#include <uv_vertex>", `#include <uv_vertex>\n#ifdef USE_MAP\n vec2 tl = vec2(mod(aTile, ${ATLAS_N}.0), floor(aTile / ${ATLAS_N}.0));\n vMapUv = (tl + 0.03 + uv * 0.94) / ${ATLAS_N}.0;\n vMapUv.y = 1.0 - vMapUv.y;\n#endif\n vLoc = position; vSeed = aTile;`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float uTime; uniform vec3 uKeyDir; uniform float uGlint;\nvarying vec3 vLoc; varying float vSeed;\nfloat h13(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }`)
      .replace("#include <opaque_fragment>", `
        {
          vec3 cell = floor(vLoc * 7.0 + vSeed * 3.17);
          float hh = h13(cell);
          float tw = 0.55 + 0.45 * sin(uTime * (1.5 + 5.0 * hh) + hh * 60.0);
          float face = pow(max(dot(normal, uKeyDir), 0.0), 2.0);
          float g = step(0.955, hh) * tw * face * uGlint;
          outgoingLight += vec3(1.0, 0.97, 0.9) * g * 0.55;
        }
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => "flower-v1";
  return m;
}

// ——— the particle system ———
// kinds
const K_CLUMP = 0, K_CRUMB = 1, K_CHUNK = 2, K_STEM = 3, K_KIEF = 4, K_FLAKE = 5, K_SHAG = 6, K_ADD = 7;

// fine-cut tobacco: a thin ribbon, slightly curled
function shagGeometry() {
  const g = new THREE.BoxGeometry(1, 0.11, 0.26, 8, 1, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setY(i, p.getY(i) + Math.sin((x + 0.5) * Math.PI) * 0.12); p.setZ(i, p.getZ(i) + Math.sin((x + 0.5) * Math.PI * 2 + 0.6) * 0.1); }
  g.computeVertexNormals();
  return g;
}
// dry add-ins (by ADDONS id): look + how many / how big (mm)
const ADD_LOOK = {
  hash: { geo: () => clusterGeometry(91, 3, 0, { rough: 0.22, spread: 0.8 }), s: [1.4, 3.0], n: 34, k: 1.35 },
  terp: { geo: () => new THREE.IcosahedronGeometry(0.5, 1), s: [0.8, 1.35], n: 26, wet: true, k: 1.25 },
  lavender: { geo: () => clusterGeometry(101, 3, 0, { rough: 0.3, spread: 0.7 }), s: [0.9, 1.45], n: 64, k: 1.2 },
  rose: { geo: () => clusterGeometry(111, 2, 0, { rough: 0.25, flat: 0.1, spread: 1.3 }), s: [2.6, 4.2], n: 26 },
  mint: { geo: () => clusterGeometry(121, 2, 0, { rough: 0.3, flat: 0.14, spread: 1.2 }), s: [1.8, 3.0], n: 32 },
  damiana: { geo: () => clusterGeometry(131, 2, 0, { rough: 0.32, flat: 0.18 }), s: [1.2, 2.2], n: 40 },
};

export class Flower {
  // J: joint geometry {L, x0, zAxis, uMix0, uMix1, rho(u)}
  // opts: {quality, strains:[{st,w}], kief, kiefPal, atlas, tobacco (0..1), adds:[{id, c:"#hex"}]}
  constructor(J, opts) {
    this.J = J;
    const q = opts.quality ?? 1;
    const R = (this.R = rng(opts.seed || 4242));
    this.atlas = opts.atlas;
    this.wetMat = opts.wetMaterial || null;
    // core volume decides how much flower we need (joint always looks properly filled)
    let vol = 0;
    for (let u = J.uMix0; u < J.uMix1; u += 0.5) vol += Math.PI * J.rho(u) ** 2 * 0.5;
    this.coreVol = vol;
    const k = clamp(vol / 7000, 0.45, 1.6) * q;
    // spliff: tobacco takes its share of the volume (fewer buds, many fine strands)
    const tob = clamp(opts.tobacco || 0, 0, 0.8), kw = 1 - tob * 0.62;
    const counts = {
      chunk: Math.max(4, Math.round(14 * k * kw)), clump: Math.round(1450 * k * kw), crumb: Math.round(1400 * k * kw),
      flake: Math.round(160 * k * kw), stem: Math.max(3, Math.round(12 * k * kw)), shag: Math.round(2600 * k * tob),
      kief: opts.kief ? Math.round(820 * Math.min(1.2, k)) : 0,
    };
    this.counts = counts;
    // geometries (variants)
    this.geos = {
      clump: [clusterGeometry(11, 6, 0, { rough: 0.3 }), clusterGeometry(23, 5, 0, { rough: 0.34, spread: 1.1 }), clusterGeometry(37, 7, 0, { rough: 0.28, spread: 0.9 })],
      chunk: clusterGeometry(51, 12, 1, { rough: 0.26, spread: 1.2 }),
      crumb: clusterGeometry(61, 1, 0, { rough: 0.42 }),
      flake: clusterGeometry(71, 2, 0, { rough: 0.3, flat: 0.28 }),
      stem: new THREE.CylinderGeometry(0.42, 0.55, 1, 6, 1),
      kief: clusterGeometry(81, 1, 0, { rough: 0.35 }),
      pistil: pistilGeometry(5),
    };
    if (counts.shag) this.geos.shag = shagGeometry();
    const adds = (opts.adds || []).filter((a) => ADD_LOOK[a.id]);
    for (const a of adds) this.geos["add-" + a.id] = ADD_LOOK[a.id].geo();
    // ——— particle table ———
    const P = [];
    const pickStrain = () => { let r = R(), acc = 0; for (let i = 0; i < opts.strains.length; i++) { acc += opts.strains[i].w; if (r <= acc) return i; } return opts.strains.length - 1; };
    const tileOf = (si) => { const l = this.atlas.lists[si] || this.atlas.lists[0]; return l[Math.floor(R() * l.length)]; };
    const add = (kind, size, sx, sy, sz, extra = {}) => { const si = pickStrain(); P.push({ kind, size, sx, sy, sz, si, tile: tileOf(si), ...extra }); };
    for (let i = 0; i < counts.chunk; i++) { const s = 3.8 + R() * 1.3; add(K_CHUNK, s, s * (0.9 + R() * 0.2), s * (0.75 + R() * 0.2), s * (0.9 + R() * 0.25)); }
    for (let i = 0; i < counts.clump; i++) {
      // log-normal around 1.9 mm, clamped to 1–3.2
      const s = clamp(Math.exp(Math.log(1.85) + gauss(R) * 0.3), 1.0, 3.2);
      add(K_CLUMP, s, s * (0.85 + R() * 0.3), s * (0.7 + R() * 0.3), s * (0.85 + R() * 0.3), { v: i % 3 });
    }
    for (let i = 0; i < counts.crumb; i++) { const s = 0.3 + R() * R() * 0.6 + R() * 0.12; add(K_CRUMB, s, s, s * (0.6 + R() * 0.4), s * (0.8 + R() * 0.4)); }
    for (let i = 0; i < counts.flake; i++) { const s = 1.0 + R() * 1.5; add(K_FLAKE, s, s * 1.2, s, s * (0.7 + R() * 0.4)); }
    for (let i = 0; i < counts.stem; i++) { const l = 2.4 + R() * 3.8; add(K_STEM, l * 0.5, 0.5 + R() * 0.25, l, 0.5 + R() * 0.25); }
    for (let i = 0; i < counts.shag; i++) { const l = 1.4 + R() * 2.2; P.push({ kind: K_SHAG, size: 0.5, sx: l, sy: 1, sz: 0.8 + R() * 0.6, si: 0, tile: 0 }); }
    const nFlower = P.length;
    for (let i = 0; i < counts.kief; i++) { const s = 0.24 + R() * 0.36; P.push({ kind: K_KIEF, size: s, sx: s, sy: s * 0.8, sz: s, si: 0, tile: 0, kief: true }); }
    this.nKief = counts.kief;
    // sprinkled from above (no grinder): hash crumbs, terp droplets, dried flowers and herbs
    for (const a of adds) {
      const L = ADD_LOOK[a.id], n = Math.round(L.n * clamp(k, 0.7, 1.3));
      for (let i = 0; i < n; i++) { const s = lerp(L.s[0], L.s[1], R() * R() * 0.6 + R() * 0.4); P.push({ kind: K_ADD, add: a.id, c: a.c, wet: !!L.wet, size: s, sx: s * (0.85 + R() * 0.3), sy: s * (0.7 + R() * 0.3), sz: s * (0.85 + R() * 0.3), si: 0, tile: 0, drop: true }); }
    }
    this.P = P; this.N = P.length; this.nFlower = nFlower;
    // pistils attached to clumps/chunks
    const hosts = [];
    for (let i = 0; i < nFlower; i++) if (P[i].kind === K_CLUMP || P[i].kind === K_CHUNK) hosts.push(i);
    const nPist = Math.round(hosts.length * 0.26);
    this.pist = [];
    for (let i = 0; i < nPist; i++) {
      const h = hosts[Math.floor(R() * hosts.length)];
      const th = R() * Math.PI * 2, ph = Math.acos(2 * R() - 1);
      const dx = Math.sin(ph) * Math.cos(th), dy = Math.cos(ph), dz = Math.sin(ph) * Math.sin(th);
      // orientation: pistil local +X along the surface normal-ish, tilted
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), new THREE.Vector3(dx + (R() - 0.5) * 0.9, dy + (R() - 0.5) * 0.9, dz + (R() - 0.5) * 0.9).normalize());
      const pc = hexToRgb(opts.strains[P[h].si].st?.bud?.pistil || "#e58a2b");
      const kk = 0.55 + R() * 0.5;
      this.pist.push({ h, d: [dx * 0.38, dy * 0.38, dz * 0.38], q: [q.x, q.y, q.z, q.w], s: (1.1 + R() * 1.6) * (P[h].kind === K_CHUNK ? 1.2 : 1), c: [(pc[0] / 255) * kk, (pc[1] / 255) * kk * 0.92, (pc[2] / 255) * kk * 0.8] });
    }
    // per-particle attributes
    const N = this.N;
    this.q = new Float32Array(N * 4); // rest orientation
    this.ax = new Float32Array(N * 4); // tumble axis + speed
    for (let i = 0; i < N; i++) {
      const qq = new THREE.Quaternion().setFromEuler(new THREE.Euler(R() * 6.28, R() * 6.28, R() * 6.28));
      if (P[i].kind === K_FLAKE || P[i].kind === K_SHAG || (P[i].kind === K_ADD && P[i].add !== "terp")) qq.setFromEuler(new THREE.Euler((R() - 0.5) * 0.7, R() * 6.28, (R() - 0.5) * 0.7)); // flakes lie flat
      if (P[i].kind === K_STEM) qq.setFromEuler(new THREE.Euler(Math.PI / 2 + (R() - 0.5) * 0.4, R() * 6.28, (R() - 0.5) * 0.3, "YXZ"));
      this.q.set([qq.x, qq.y, qq.z, qq.w], i * 4);
      const a = new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).normalize();
      this.ax.set([a.x, a.y, a.z, (6 + R() * 14) * (R() < 0.5 ? -1 : 1)], i * 4);
    }
    // colour tint per particle (brightness + hue jitter); flakes darker/greener, stems pale
    this.tint = new Float32Array(N * 3);
    const kpal = opts.kiefPal || [[0.86, 0.72, 0.38]];
    for (let i = 0; i < N; i++) {
      const p = P[i];
      let r = 1, g = 1, b = 1;
      const f = 0.78 + R() * 0.42;
      if (p.kind === K_FLAKE) { r = 0.55; g = 0.72; b = 0.5; }
      if (p.kind === K_CRUMB) { r = g = b = 0.92; }
      if (p.kind === K_STEM) { r = 0.8; g = 0.8; b = 0.6; }
      if (p.kind === K_KIEF) { const c = kpal[Math.floor(R() * kpal.length)]; r = c[0] * 1.5; g = c[1] * 1.32; b = c[2] * 1.0; }
      if (p.kind === K_SHAG) { const v = R(); r = 0.5 + v * 0.3; g = 0.31 + v * 0.19; b = 0.13 + v * 0.09; } // golden-virginia browns
      if (p.kind === K_ADD) { const c = hexToRgb(p.c), kk = ADD_LOOK[p.add].k || 1; r = (c[0] / 255) * kk; g = (c[1] / 255) * kk; b = (c[2] / 255) * kk; if (p.add === "rose") { const v = R(); r *= 0.8 + v * 0.3; g *= 0.6 + v * 0.5; } }
      this.tint.set([r * f, g * f, b * f], i * 3);
    }
    this.buildMeshes(opts.material, opts.plainMaterial, opts.castShadow !== false);
  }

  buildMeshes(mat, plain, cast) {
    const P = this.P, groups = new Map();
    const keyOf = (p) => (p.kind === K_CLUMP ? "clump" + p.v : p.kind === K_CHUNK ? "chunk" : p.kind === K_CRUMB ? "crumb" : p.kind === K_FLAKE ? "flake" : p.kind === K_STEM ? "stem" : p.kind === K_SHAG ? "shag" : p.kind === K_ADD ? "add-" + p.add : "kief");
    for (let i = 0; i < this.N; i++) { const k = keyOf(P[i]); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); }
    this.meshes = [];
    this.slot = new Int32Array(this.N * 2);
    for (const [k, list] of groups) {
      const geo = k.startsWith("clump") ? this.geos.clump[+k.slice(5)] : this.geos[k];
      const g2 = geo.clone();
      const textured = k !== "stem" && k !== "kief" && k !== "shag" && !k.startsWith("add-");
      if (textured) {
        const tiles = new Float32Array(list.length);
        list.forEach((pi, j) => (tiles[j] = P[pi].tile));
        g2.setAttribute("aTile", new THREE.InstancedBufferAttribute(tiles, 1));
      }
      const m = new THREE.InstancedMesh(g2, textured ? mat : k === "add-terp" && this.wetMat ? this.wetMat : plain, list.length);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3), 3);
      m.instanceColor.setUsage(THREE.DynamicDrawUsage);
      m.castShadow = cast && k !== "kief" && k !== "crumb" && k !== "shag";
      m.receiveShadow = true;
      m.frustumCulled = false;
      m.name = "flower-" + k;
      const mi = this.meshes.length;
      list.forEach((pi, j) => { this.slot[pi * 2] = mi; this.slot[pi * 2 + 1] = j; });
      this.meshes.push(m);
    }
    const pm = new THREE.InstancedMesh(this.geos.pistil, plain, Math.max(1, this.pist.length));
    pm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    pm.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, this.pist.length) * 3), 3);
    this.pist.forEach((p, j) => pm.instanceColor.setXYZ(j, p.c[0], p.c[1], p.c[2]));
    pm.castShadow = false; pm.receiveShadow = true; pm.frustumCulled = false; pm.name = "flower-pistil";
    this.pistMesh = pm;
    this.meshes.push(pm);
    this.posW = new Float32Array(this.N * 3); // current position (for pistils)
    this.qW = new Float32Array(this.N * 4);
    this.scW = new Float32Array(this.N);
  }

  // ——— schedule: chamber positions, release times, deposition, core mapping ———
  // S: {pour:[t0,t1], kief:[t0,t1], spoutAt(t, outVec3), uOfTau(tau)}
  schedule(S) {
    const J = this.J, P = this.P, N = this.N, R = rng(777);
    const n = this.nFlower;
    // release times for flower: uniform in pour window; target u from sweep (slows at far end)
    const order = [];
    for (let i = 0; i < n; i++) order.push(i);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    this.tRel = new Float32Array(N); this.tFall = new Float32Array(N);
    this.rel = new Float32Array(N * 3); this.rest = new Float32Array(N * 3); this.v0 = new Float32Array(N * 3);
    this.cham = new Float32Array(N * 3); this.core = new Float32Array(N * 3); this.ao = new Float32Array(N * 2);
    const [p0, p1] = S.pour;
    const tmp = new THREE.Vector3();
    order.forEach((pi, k) => {
      const tau = (k + R() * 0.8) / n;
      this.tRel[pi] = p0 + (p1 - p0) * tau;
    });
    const nK = this.nKief, [k0, k1] = S.kief;
    for (let i = n; i < n + nK; i++) this.tRel[i] = k0 + (k1 - k0) * ((i - n + R()) / nK);
    // sprinkles: a hand passes along the pile in the same window (left → right)
    this.dropTau = new Float32Array(N);
    for (let i = n + nK; i < N; i++) { const tau = R(); this.dropTau[i] = tau; this.tRel[i] = k0 + (k1 - k0) * clamp(tau * 0.85 + R() * 0.15, 0, 1); }
    // chamber (grinder-local): annulus bed, nearest-to-spout released first
    const cham = [];
    for (let i = 0; i < n; i++) {
      const a = R() * Math.PI * 2, r = 4 + Math.sqrt(R()) * 19;
      cham.push([Math.cos(a) * r, 0, Math.sin(a) * r]);
    }
    const sp = S.spoutLocal;
    cham.sort((A, B) => Math.hypot(B[0] - sp[0], B[2] - sp[2]) - Math.hypot(A[0] - sp[0], A[2] - sp[2]));
    const byTime = order.slice().sort((a, b) => this.tRel[a] - this.tRel[b]);
    byTime.forEach((pi, k) => {
      const c = cham[cham.length - 1 - k];
      this.cham.set([c[0], S.chamberY + (R() * 3.2 + P[pi].size * 0.3) * (1 - Math.hypot(c[0], c[2]) / 30), c[2]], pi * 3);
    });
    // ——— deposition on a heightfield (0.5 mm cells) ———
    const cell = 0.5, x0 = J.x0 + J.uMix0 - 6, x1 = J.x0 + J.uMix1 + 6, z0 = J.zAxis - 24, z1 = J.zAxis + 24;
    const gw = Math.ceil((x1 - x0) / cell), gh = Math.ceil((z1 - z0) / cell);
    const H = new Float32Array(gw * gh).fill(J.paperY);
    const hAt = (x, z) => { const i = Math.floor((x - x0) / cell), j = Math.floor((z - z0) / cell); return i < 0 || j < 0 || i >= gw || j >= gh ? J.paperY : H[j * gw + i]; };
    const footMax = (x, z, r) => { let m = J.paperY; const ri = Math.ceil(r / cell); const ci = Math.floor((x - x0) / cell), cj = Math.floor((z - z0) / cell); for (let j = -ri; j <= ri; j++) for (let i = -ri; i <= ri; i++) { if (i * i + j * j > ri * ri) continue; const a = ci + i, b = cj + j; if (a < 0 || b < 0 || a >= gw || b >= gh) continue; const h = H[b * gw + a]; if (h > m) m = h; } return m; };
    const stamp = (x, z, r, yc) => { const ri = Math.ceil(r / cell); const ci = Math.floor((x - x0) / cell), cj = Math.floor((z - z0) / cell); for (let j = -ri; j <= ri; j++) for (let i = -ri; i <= ri; i++) { const a = ci + i, b = cj + j; if (a < 0 || b < 0 || a >= gw || b >= gh) continue; const d2 = (i * i + j * j) * cell * cell; if (d2 > r * r) continue; const top = yc + Math.sqrt(r * r - d2) * 0.85; if (top > H[b * gw + a]) H[b * gw + a] = top; } };
    const repose = Math.tan((46 * Math.PI) / 180);
    const all = byTime.slice();
    for (let i = n; i < N; i++) all.push(i);
    for (const pi of all) {
      const p = P[pi], isK = p.kind === K_KIEF, isD = !!p.drop;
      const tau = isD ? this.dropTau[pi] : isK ? (this.tRel[pi] - S.kief[0]) / (S.kief[1] - S.kief[0]) : (this.tRel[pi] - p0) / (p1 - p0);
      let u = isD ? lerp(J.uMix0 + 4, J.uMix1 - 3, tau) + gauss(R) * 1.2 : isK ? lerp(J.uMix0 + 6, J.uMix1 - 5, tau) + gauss(R) * 1.5 : S.uOfTau(clamp(tau, 0, 1)) + gauss(R) * 3.2;
      // reflect at the ends instead of clamping (a clamp would stack a wall of flower there)
      { const lo = J.uMix0 + 0.6, hi = J.uMix1 - 0.4; if (u > hi) u = hi - (u - hi); if (u < lo) u = lo + (lo - u); u = clamp(u, lo, hi); }
      const rho = J.rho(u);
      let x = J.x0 + u, z = J.zAxis + gauss(R) * (isK ? 0.7 : isD ? rho * 0.45 : rho * 0.7);
      const r = Math.max(0.15, (p.kind === K_STEM ? 0.5 : p.kind === K_SHAG ? 0.32 : p.size * 0.42));
      // rest on what is under the particle's core (not its whole footprint): fluffy bits nest
      // into the gaps, so the heap is dense and low instead of a porous hedge
      let y = footMax(x, z, r * (isD ? 0.9 : 0.55)) + r * (isK ? 0.6 : 0.42);
      // roll down the slope (angle of repose)
      for (let it = 0; it < 7 && !isK && !isD; it++) { // (sprinkles stay on top, where they land)
        let best = y, bx = x, bz = z;
        for (let d = 0; d < 6; d++) {
          const a = (d / 6) * Math.PI * 2 + it, step = r * 1.1;
          const nx = x + Math.cos(a) * step * 0.35, nz = z + Math.sin(a) * step;
          const ny = footMax(nx, nz, r * 0.55) + r * 0.42;
          if (y - ny > step * repose * 0.6 && ny < best) { best = ny; bx = nx; bz = nz; }
        }
        if (best === y) break;
        x = bx; z = bz; y = best;
      }
      stamp(x, z, r, y);
      this.rest.set([x, y, z], pi * 3);
    }
    this.H = H; this.hg = { x0, z0, gw, gh, cell };
    // AO in the pile: depth under the local surface, darker near the paper
    for (let i = 0; i < N; i++) {
      const x = this.rest[i * 3], y = this.rest[i * 3 + 1], z = this.rest[i * 3 + 2];
      const top = hAt(x, z), dep = Math.max(0, top - y - P[i].size * 0.4);
      const near = clamp((y - J.paperY) / 1.6, 0, 1);
      this.ao[i * 2] = clamp(1 - dep / 3.2, 0.3, 1) * (0.72 + 0.28 * near);
    }
    // release positions and initial velocities (grinder spout at release time)
    for (let i = 0; i < N; i++) {
      if (P[i].drop) tmp.set(this.rest[i * 3] + gauss(R) * 2.5, this.rest[i * 3 + 1] + 36 + R() * 14, this.rest[i * 3 + 2] + gauss(R) * 2 - 3);
      else S.spoutAt(this.tRel[i], tmp, P[i].kind === K_KIEF);
      const jx = P[i].drop ? 0 : (R() - 0.5) * (P[i].kind === K_KIEF ? 2 : 8), jz = P[i].drop ? 0 : (R() - 0.5) * 3;
      this.rel.set([tmp.x + jx, tmp.y, tmp.z + jz], i * 3);
      const ry = tmp.y - this.rest[i * 3 + 1];
      const g = S.gravity, vy = -(10 + R() * 40);
      // solve ry + vy*t - g t²/2 = 0 → t
      const tf = (vy + Math.sqrt(vy * vy + 2 * g * ry)) / g;
      this.tFall[i] = tf;
      this.v0[i * 3 + 1] = vy;
    }
    // ——— core mapping: per 2.5 mm slice, rank by distance from the mound centroid → disk ———
    const slices = new Map();
    for (let i = 0; i < N; i++) { const u = this.rest[i * 3] - J.x0, sk = Math.floor(u / 2.5); if (!slices.has(sk)) slices.set(sk, []); slices.get(sk).push(i); }
    for (const list of slices.values()) {
      let hmax = 0;
      for (const i of list) hmax = Math.max(hmax, this.rest[i * 3 + 1]);
      const gy = J.paperY + hmax * 0.36;
      let wmax = 0.01;
      for (const i of list) wmax = Math.max(wmax, Math.abs(this.rest[i * 3 + 2] - J.zAxis));
      const keyd = list.map((i) => {
        const dz = (this.rest[i * 3 + 2] - J.zAxis) / wmax, dy = (this.rest[i * 3 + 1] - gy) / Math.max(1, hmax - gy);
        return { i, d: Math.hypot(dz, dy), a: Math.atan2(dy, dz) };
      }).sort((a, b) => a.d - b.d);
      keyd.forEach((e, k) => {
        const i = e.i, u = this.rest[i * 3] - J.x0, rho = J.rho(u);
        const sz = P[i].kind === K_STEM ? 0.8 : P[i].size * 0.86;
        const rmax = Math.max(0, rho - 0.18 - sz * 0.5);
        const r = Math.min(rmax, rho * 0.97 * Math.sqrt((k + 0.5) / keyd.length));
        this.core.set([u, r, e.a + (R() - 0.5) * 0.25], i * 3);
        // AO in the core: outer layer lit through the open end, centre darker
        this.ao[i * 2 + 1] = 0.5 + 0.5 * (r / Math.max(0.5, rho));
      });
    }
    // squeeze delay: outer particles get pushed first by the rising walls
    this.delay = new Float32Array(N);
    for (let i = 0; i < N; i++) { const u = this.rest[i * 3] - J.x0; this.delay[i] = clamp(1 - Math.abs(this.rest[i * 3 + 2] - J.zAxis) / (J.rho(u) * 2.4), 0, 1) * 0.55; }
    this.S = S;
  }

  // Pile height at world (x,z) — used for the paper AO under the pile
  pileHeight(x, z) {
    const g = this.hg; if (!g) return 0;
    const i = Math.floor((x - g.x0) / g.cell), j = Math.floor((z - g.z0) / g.cell);
    if (i < 0 || j < 0 || i >= g.gw || j >= g.gh) return 0;
    return this.H[j * g.gw + i] - this.J.paperY;
  }

  // ——— per-frame ———
  // st: {t, time, grinderM (Float32Array16 world matrix of grinder body), showChamber, squeeze, phi, beta, alpha, zc, packDu, compress, coreLift, burnX}
  update(st) {
    const J = this.J, P = this.P, N = this.N, t = st.t;
    const M = st.grinderM;
    const sinP = Math.sin(st.phi), cosP = Math.cos(st.phi);
    const out = [0, 0, 0, 0];
    const meshes = this.meshes;
    const g = this.S.gravity;
    const coreRot = st.beta + st.alpha;
    const cr = Math.cos(coreRot), sr = Math.sin(coreRot);
    for (let i = 0; i < N; i++) {
      const p = P[i];
      let x, y, z, sc = 1, qx = this.q[i * 4], qy = this.q[i * 4 + 1], qz = this.q[i * 4 + 2], qw = this.q[i * 4 + 3];
      let ao = this.ao[i * 2];
      const tr = this.tRel[i];
      if (t < tr) {
        // in the grinder chamber (or hidden while the grinder is closed)
        if (!st.showChamber || p.kind === K_KIEF || p.drop) { sc = 0; x = y = z = 0; }
        else {
          const lx = this.cham[i * 3], ly = this.cham[i * 3 + 1], lz = this.cham[i * 3 + 2];
          x = M[0] * lx + M[4] * ly + M[8] * lz + M[12];
          y = M[1] * lx + M[5] * ly + M[9] * lz + M[13];
          z = M[2] * lx + M[6] * ly + M[10] * lz + M[14];
          ao = 0.62;
        }
      } else {
        const tau = t - tr, tf = this.tFall[i];
        const rx = this.rest[i * 3], ry = this.rest[i * 3 + 1], rz = this.rest[i * 3 + 2];
        if (tau < tf) {
          const k = tau / tf;
          x = lerp(this.rel[i * 3], rx, k);
          z = lerp(this.rel[i * 3 + 2], rz, k * (2 - k));
          y = this.rel[i * 3 + 1] + this.v0[i * 3 + 1] * tau - 0.5 * g * tau * tau;
          // tumble towards the rest orientation
          const ang = this.ax[i * 4 + 3] * (tf - tau) * 0.5, s = Math.sin(ang);
          qmul(out, this.ax[i * 4] * s, this.ax[i * 4 + 1] * s, this.ax[i * 4 + 2] * s, Math.cos(ang), qx, qy, qz, qw);
          qx = out[0]; qy = out[1]; qz = out[2]; qw = out[3];
          ao = 0.95;
        } else {
          x = rx; y = ry; z = rz;
          const ts = tau - tf;
          if (ts < 0.22) y += p.size * 0.35 * Math.abs(Math.sin(ts * 34)) * Math.exp(-ts * 22);
        }
        // taco squeeze → packed core
        if (st.squeeze > 0) {
          const u0 = this.core[i * 3], r = this.core[i * 3 + 1], a = this.core[i * 3 + 2];
          const k = smooth((st.squeeze - this.delay[i]) / (1 - 0.55));
          let u = u0;
          if (st.packDu > 0) u -= st.packDu * clamp((u0 - (J.uMix1 - 9)) / 9, 0, 1);
          const rho = J.rho(u);
          const cy = rho + st.coreLift, cz = st.zc;
          // core-relative target, rotated by the pinch/roll angle about the axis
          const ca = Math.cos(a), sa = Math.sin(a);
          const tz = r * ca, ty = r * sa;
          const kz = tz * cr - ty * sr, ky = tz * sr + ty * cr;
          // pile position relative to the core centre (unrotated U frame)
          let pz = lerp(z - cz, kz, k), py = lerp(y - cy, ky, k);
          x = lerp(x, J.x0 + u, k);
          if (k < 1) {
            // keep inside the taco U (rotated by beta): never through the paper
            const cb = Math.cos(-st.beta), sb = Math.sin(-st.beta);
            let az = pz * cb - py * sb, ay = pz * sb + py * cb;
            const sgn = az >= 0 ? 1 : -1; let aa = Math.abs(az);
            const rp = p.size * 0.38, ang = Math.atan2(aa, -ay);
            if (ang <= st.phi) {
              const rr = Math.hypot(aa, ay), rm = rho - rp;
              if (rr > rm) { aa *= rm / rr; ay *= rm / rr; }
            } else {
              const ex = rho * sinP, ey = -rho * cosP;
              const dist = (aa - ex) * -sinP + (ay - ey) * cosP;
              if (dist < rp) { aa += -sinP * (rp - dist); ay += cosP * (rp - dist); }
            }
            az = aa * sgn;
            pz = az * Math.cos(st.beta) - ay * Math.sin(st.beta); py = az * Math.sin(st.beta) + ay * Math.cos(st.beta);
          }
          z = cz + pz; y = cy + py;
          sc = lerp(1, st.compress, k);
          // orientation turns with the core
          if (k > 0) { const hk = -Math.sin(coreRot * 0.5 * k), wk = Math.cos(coreRot * 0.5 * k); qmul(out, hk, 0, 0, wk, qx, qy, qz, qw); qx = out[0]; qy = out[1]; qz = out[2]; qw = out[3]; }
          ao = lerp(ao, this.ao[i * 2 + 1], k);
        }
      }
      if (x > st.burnX) sc = 0; // burnt: past the ember, under the ash
      const mi = this.slot[i * 2], j = this.slot[i * 2 + 1];
      const m = meshes[mi];
      composeInto(m.instanceMatrix.array, j * 16, x, y, z, qx, qy, qz, qw, p.sx * sc, p.sy * sc, p.sz * sc);
      const c = m.instanceColor.array;
      c[j * 3] = this.tint[i * 3] * ao; c[j * 3 + 1] = this.tint[i * 3 + 1] * ao; c[j * 3 + 2] = this.tint[i * 3 + 2] * ao;
      this.posW[i * 3] = x; this.posW[i * 3 + 1] = y; this.posW[i * 3 + 2] = z;
      this.qW[i * 4] = qx; this.qW[i * 4 + 1] = qy; this.qW[i * 4 + 2] = qz; this.qW[i * 4 + 3] = qw;
      this.scW[i] = sc * p.size;
    }
    // pistils follow their host
    const pm = this.pistMesh, pa = pm.instanceMatrix.array;
    for (let j = 0; j < this.pist.length; j++) {
      const ps = this.pist[j], h = ps.h;
      const s = this.scW[h];
      const hx2 = this.qW[h * 4], hy2 = this.qW[h * 4 + 1], hz2 = this.qW[h * 4 + 2], hw2 = this.qW[h * 4 + 3];
      // rotate offset by host quaternion
      const vx = ps.d[0] * s, vy = ps.d[1] * s, vz = ps.d[2] * s;
      const tx = 2 * (hy2 * vz - hz2 * vy), ty = 2 * (hz2 * vx - hx2 * vz), tz = 2 * (hx2 * vy - hy2 * vx);
      const ox = vx + hw2 * tx + (hy2 * tz - hz2 * ty), oy = vy + hw2 * ty + (hz2 * tx - hx2 * tz), oz = vz + hw2 * tz + (hx2 * ty - hy2 * tx);
      qmul(out, hx2, hy2, hz2, hw2, ps.q[0], ps.q[1], ps.q[2], ps.q[3]);
      const k = s > 0 ? ps.s : 0;
      composeInto(pa, j * 16, this.posW[h * 3] + ox, this.posW[h * 3 + 1] + oy, this.posW[h * 3 + 2] + oz, out[0], out[1], out[2], out[3], k, k, k);
    }
    for (const m of meshes) { m.instanceMatrix.needsUpdate = true; if (m !== pm) m.instanceColor.needsUpdate = true; }
  }

  dispose() {
    for (const m of this.meshes) { m.geometry.dispose(); m.dispose?.(); }
    for (const k in this.geos) { const g = this.geos[k]; if (Array.isArray(g)) g.forEach((x) => x.dispose()); else g.dispose(); }
  }
}
