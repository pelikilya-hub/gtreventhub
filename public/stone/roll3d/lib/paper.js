// Rolling paper as a deformable grid. (u, v) = (along the length, across from the near edge).
// States: flat (curl, factory crease, crinkles) → taco (U around the mix) → pinch-roll →
// tuck (near flap wraps over and under the mix) → carpet roll toward the gum edge
// (spiral: every turn sits one paper thickness further out → real overlap and a seam) → twist.
import * as THREE from "../vendor/three.module.min.js";
import { clamp, smooth, makeNoise2 } from "./util.js";

export const PAPER_THK = 0.11;

export function createPaper(J, maps, uniforms) {
  // u samples: coarse along the body, fine at the tip (twist) and at the filter end
  const us = [];
  for (let u = 0; u < J.L - 15; u += 1.25) us.push(u);
  for (let u = J.L - 15; u <= J.L + 1e-6; u += 0.32) us.push(Math.min(u, J.L));
  if (us[us.length - 1] < J.L) us.push(J.L);
  const vs = [];
  const nv = Math.ceil(J.Wp / 0.55);
  for (let i = 0; i <= nv; i++) vs.push((i / nv) * J.Wp);
  const NU = us.length, NV = vs.length;
  const pos = new Float32Array(NU * NV * 3), uv = new Float32Array(NU * NV * 2);
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    const k = j * NU + i;
    uv[k * 2] = us[i] / J.L; uv[k * 2 + 1] = 1 - vs[j] / J.Wp;
  }
  const idx = [];
  for (let j = 0; j < NV - 1; j++) for (let i = 0; i < NU - 1; i++) {
    const a = j * NU + i, b = a + 1, c = a + NU, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setIndex(idx);
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(NU * NV * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));

  const mat = new THREE.MeshStandardMaterial({
    map: maps.map, bumpMap: maps.map, bumpScale: 0.9, color: new THREE.Color(0.8, 0.765, 0.7), roughness: 0.84, metalness: 0, side: THREE.DoubleSide,
    transparent: true, opacity: 1 - J.paper.see * 0.5, envMapIntensity: 0.55,
  });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      uWet: uniforms.uWet, uGumV: { value: maps.gumV }, uBurnU: uniforms.uBurnU, uL: { value: J.L },
      uTime: uniforms.uTime, uPileAO: uniforms.uPileAO, uPileZ: uniforms.uPileZ, uPileW: uniforms.uPileW, uGlow: uniforms.uPaperGlow,
      uKeyDir: uniforms.uKeyDir, uKeyCol: uniforms.uKeyCol, uRolled: uniforms.uRolled, uMixU: { value: new THREE.Vector2(J.uMix0, J.uMix1) },
    });
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vPUv;\nvarying vec3 vWPos;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvPUv = uv;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec2 vPUv; varying vec3 vWPos;
        uniform float uWet, uGumV, uBurnU, uL, uTime, uPileAO, uPileZ, uGlow, uRolled; uniform vec2 uPileW, uMixU; uniform vec3 uKeyDir, uKeyCol;
        float ph(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float pn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(ph(i), ph(i+vec2(1,0)), f.x), mix(ph(i+vec2(0,1)), ph(i+vec2(1,1)), f.x), f.y); }`)
      .replace("#include <map_fragment>", `#include <map_fragment>
        float uMm = vPUv.x * uL;
        float gum = smoothstep(uGumV + 0.004, uGumV - 0.004, vPUv.y);
        diffuseColor.rgb *= mix(1.0, 0.86, gum * uWet);
        // contact AO under the pile (flat paper only)
        float pw = uPileW.x + uPileW.y * uMm;
        float dz = (vWPos.z - uPileZ) / max(pw, 0.5);
        diffuseColor.rgb *= 1.0 - uPileAO * 0.38 * exp(-dz * dz * 1.6) * step(0.0, uMm - 17.0);
        // rolled: the mix shows faintly through thin paper (mottled, slightly green-brown)
        {
          float inMix = smoothstep(uMixU.x - 0.5, uMixU.x + 1.5, uMm) * (1.0 - smoothstep(uMixU.y - 1.0, uMixU.y + 2.0, uMm));
          float mot = pn(vec2(uMm * 0.9, vPUv.y * 26.0)) * 0.6 + pn(vec2(uMm * 2.7, vPUv.y * 70.0)) * 0.4;
          float k = uRolled * inMix * (0.1 + 0.16 * smoothstep(0.35, 0.8, mot));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.78, 0.8, 0.66), k * 2.2);
        }
        // burn: ash beyond the front, glowing ring at the front
        float bn = pn(vec2(uMm * 2.2, vPUv.y * 40.0)) * 0.6 + pn(vec2(uMm * 6.0, vPUv.y * 90.0)) * 0.4;
        float front = uBurnU + (bn - 0.5) * 0.9;
        if (uMm > front + 0.45) discard; // burnt away beyond a thin ash rim
        float ash = smoothstep(front - 0.25, front + 0.25, uMm);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.33, 0.31) * (0.75 + bn * 0.5), ash);
        float charW = smoothstep(front - 1.6, front - 0.2, uMm) * (1.0 - ash);
        diffuseColor.rgb *= 1.0 - charW * 0.75;`)
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
        // thin paper is translucent: the side facing away from the key still glows warmly
        { float back = max(0.0, -dot(normal, uKeyDir)); reflectedLight.directDiffuse += diffuseColor.rgb * uKeyCol * back * RECIPROCAL_PI * 0.6; }`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.32, gum * uWet);`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        {
          float glowBand = exp(-pow((uMm - front) / 0.45, 2.0)) * step(uBurnU, uL - 0.01);
          float flick = 0.75 + 0.25 * sin(uTime * 13.0 + bn * 20.0);
          totalEmissiveRadiance += vec3(1.0, 0.32, 0.06) * glowBand * flick * 2.6;
          totalEmissiveRadiance += diffuseColor.rgb * uGlow * (1.0 - ash);
        }`);
  };
  mat.customProgramCacheKey = () => "paper-v3";
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
  mesh.name = "paper";

  const noise = makeNoise2(41);
  // flat rest shape (crinkles, curl, factory crease); precomputed per vertex
  const flatY = new Float32Array(NU * NV);
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    const u = us[i], v = vs[j];
    const edge = Math.max(smooth(1 - v / 5), smooth(1 - (J.Wp - v) / 5)) * 0.32 + smooth(1 - u / 4) * 0.12 + smooth(1 - (J.L - u) / 4) * 0.18;
    const vt0 = J.vt(0), crease = (v < vt0 ? (vt0 - v) / vt0 : (v - vt0) / (J.Wp - vt0)) * 0.24;
    const cr = (noise(u * 0.11, v * 0.16) - 0.5) * 0.22 + (noise(u * 0.5 + 40, v * 0.5) - 0.5) * 0.06;
    flatY[j * NU + i] = Math.max(0, edge + crease + cr + 0.15); // never below the counter
  }
  // crinkle field: handled paper is never perfectly smooth (elongated along the length)
  const crk = new Float32Array(NU * NV);
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    const u = us[i], v = vs[j];
    crk[j * NU + i] = (noise(u * 0.09 + 7, v * 0.3) - 0.5) * 2 + (noise(u * 0.4 + 20, v * 0.9 + 3) - 0.5) * 0.7;
  }
  const P = { mesh, geo, us, vs, NU, NV, flatY, crk, last: "" };
  P.flatYAt = (u, v) => {
    let i = 0; while (i < NU - 2 && us[i + 1] < u) i++;
    const j = clamp(Math.round((v / J.Wp) * (NV - 1)), 0, NV - 1);
    return flatY[j * NU + i];
  };
  return P;
}

// free part of a taco wall beyond the arc: straight, then the top edge springs back outward
// (a gentle arc, never inward → always outside the flower's U-wall). Writes (dz, dy) to _w.
const _w = [0, 0];
function wall(rs, phi, l, len) {
  const ex = rs * Math.sin(phi), ey = -rs * Math.cos(phi);
  const k = smooth(phi / 1.1);
  const l0 = len * 0.42, Rf = 11;
  if (l <= l0 || k <= 0) { _w[0] = ex + l * Math.cos(phi); _w[1] = ey + l * Math.sin(phi); return; }
  const s = l - l0, R = Rf / k, a1 = phi - s / R;
  _w[0] = ex + l0 * Math.cos(phi) + R * (Math.sin(phi) - Math.sin(a1));
  _w[1] = ey + l0 * Math.sin(phi) + R * (Math.cos(a1) - Math.cos(phi));
}

// st: {dropY, dropTilt, wob, time, phiN, phiF, beta, tuck, rollP, zc, twist, flat, seam}
export function deformPaper(P, J, st) {
  const key = [st.dropY, st.phiN, st.phiF, st.beta, st.tuck, st.rollP, st.zc, st.twist, st.flat, st.wob, st.seam || 0].map((x) => x.toFixed(4)).join("|");
  if (key === P.last) return false;
  P.last = key;
  const pos = P.geo.attributes.position.array;
  const { us, vs, NU, NV, flatY } = P;
  const thk = PAPER_THK, Wp = J.Wp;
  const cb = Math.cos(st.beta), sb = Math.sin(st.beta);
  const crk = P.crk;
  const ampC = st.rollP > 0 ? 0.045 + 0.05 * (1 - st.rollP) : 0.16 * clamp((1 - st.flat) / 0.65, 0, 1);
  for (let i = 0; i < NU; i++) {
    const u0 = us[i];
    const rho = J.rhoPaper(u0);
    const vt = J.vt(u0);
    const TP = 2 * Math.PI * rho;
    const vc = vt + st.rollP * (Wp - vt);
    const cy = rho + (thk * vc) / TP;
    // hand-formed, not machined: the wall angle wanders a little along the length and the
    // ends stay more open (only ever opener than the flower's U-wall → never through the mix)
    const org = 1 - 0.07 * (0.5 + 0.5 * Math.sin(u0 * 0.085 + 1.3)) * (0.6 + 0.4 * Math.sin(u0 * 0.31)) - 0.1 * smooth(1 - u0 / 9) - 0.1 * smooth(1 - (J.L - u0) / 7);
    const phiN0 = st.phiN * org, phiF0 = st.phiF * org;
    const phiN = phiN0 + (vt / rho - phiN0) * st.tuck;
    // twist parameters for this column: a short neck gathers the paper into pleats, then a thin
    // twisted rope (helical ridges) that ends in a small frayed flare, bent a little to one side
    const w = clamp((u0 - J.uTw0) / (J.L - J.uTw0), 0, 1);
    const tw = st.twist * (u0 > J.uTw0 ? 1 : 0);
    const neck = Math.pow(Math.sin(clamp(w / 0.72, 0, 1) * Math.PI / 2), 1.15);
    const rTgt = (rho + (J.rRope - rho) * neck) * (1 + 0.35 * smooth((w - 0.88) / 0.12));
    const shrink = 1 + (rTgt / rho - 1) * tw;
    const spin = tw * (w * 2 + w * w * 6);
    const gath = Math.sin(Math.PI * clamp(w / 0.8, 0, 1)), rope = smooth((w - 0.55) / 0.2) * (1 - smooth((w - 0.9) / 0.1)), fray = smooth((w - 0.88) / 0.12);
    const ux = J.uTw0 + (u0 - J.uTw0) * (1 - 0.12 * tw * w);
    const x = J.x0 + (u0 > J.uTw0 ? ux : u0);
    // sealed: the seam runs a little diagonally (hand-rolled paper never lines up perfectly)
    const seamA = (st.seam || 0) * 1.2 * (u0 / J.L - 0.5);
    for (let j = 0; j < NV; j++) {
      const v = vs[j];
      const k = (j * NU + i) * 3;
      let dz, dy, onCounter = false;
      if (st.rollP <= 0) {
        const s = v - vt;
        if (s < 0) {
          const a = -s, rs = rho + (thk * v) / TP, phi = phiN;
          if (a <= rs * phi) { const th = a / rs; dz = rs * Math.sin(th); dy = -rs * Math.cos(th); }
          else { wall(rs, phi, a - rs * phi, vt - rs * phi); dz = _w[0]; dy = _w[1]; }
        } else {
          const a = s, rs = rho + (thk * vt) / TP, phi = phiF0;
          if (a <= rs * phi) { const th = a / rs; dz = -rs * Math.sin(th); dy = -rs * Math.cos(th); }
          else { wall(rs, phi, a - rs * phi, Wp - vt - rs * phi); dz = -_w[0]; dy = _w[1]; }
        }
        if (st.beta !== 0) { const z2 = dz * cb - dy * sb, y2 = dz * sb + dy * cb; dz = z2; dy = y2; }
      } else if (v <= vc) { // (<=: the gum edge itself is wrapped once fully rolled, not left on the counter)
        const sc = vc - v, rs = rho + (thk * v) / TP, th = sc / rho + seamA;
        dz = rs * Math.sin(th); dy = -rs * Math.cos(th);
      } else {
        dz = -(v - vc); dy = -cy; onCounter = true;
      }
      let y = cy + dy, z = st.zc + dz;
      // twist: shrink radius, spiral creases, tail flare
      if (tw > 0 && !onCounter) {
        let r = Math.hypot(dz, dy), a = Math.atan2(dy, dz);
        // pleats where the paper gathers, helical ridges along the rope, a ragged frayed end;
        // outer turns stay a hair outside the inner ones (no z-fighting once squeezed thin)
        const crease = 1 + tw * (gath * (0.2 * Math.sin(a * 7 + w * 17) + 0.08 * Math.sin(a * 12 - w * 29 + 2.1)) + rope * (0.14 * Math.sin(a * 3 + w * 4) + 0.07 * Math.sin(a * 7 - w * 11 + v * 0.3)) + fray * 0.16 * Math.sin(a * 3 + v * 0.9 + w * 9));
        r = r * shrink * crease + tw * neck * 0.14 * (v / Wp);
        a += spin;
        dz = r * Math.cos(a); dy = r * Math.sin(a);
        const bend = tw * smooth((w - 0.35) / 0.65);
        y = cy + dy - bend * 0.5; z = st.zc + dz + bend * 0.7;
      }
      if (ampC > 0 && !onCounter) {
        // displace radially from the core axis (exact normal on the arcs, close enough on the walls)
        const rr = Math.hypot(dz, dy) || 1, d = crk[j * NU + i] * ampC;
        y += (dy / rr) * d; z += (dz / rr) * d;
      }
      const xx = x;
      // flat rest shape fades out as the paper is formed
      const f = flatY[j * NU + i] * st.flat;
      if (y < 0.06 + f) y = 0.06 + f;
      pos[k] = xx; pos[k + 1] = y + st.dropY + (st.wob ? Math.sin(u0 * 0.07 + st.time * 7) * st.wob + Math.sin(v * 0.12 + st.time * 5) * st.wob * 0.6 : 0); pos[k + 2] = z;
    }
  }
  P.geo.attributes.position.needsUpdate = true;
  P.geo.computeVertexNormals();
  return true;
}
