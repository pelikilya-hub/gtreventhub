// Matte black anodised aluminium grinder: lathe body with parting lines, knurled bands,
// diamond teeth (lid underside + chamber floor), magnet, pass-through holes. No text/logos.
// Pose is a pure function of time (so skip/seek and particle release are deterministic).
import * as THREE from "../vendor/three.module.min.js";
import { knurlNormal, latheRings } from "./textures.js";
import { clamp, seg, smooth, easeInOut, easeIn, easeOut, lerp, rng } from "./util.js";

export const GR = { R: 28, H: 30, rIn: 24.6, floorY: 22, lidH: 12.6 };

function lathe(points, segs = 96) {
  const g = new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segs);
  return g;
}

export function buildGrinder(envIntensity = 1) {
  const group = new THREE.Group();
  group.name = "grinder";
  const anod = new THREE.MeshPhysicalMaterial({ color: 0x2b2d33, metalness: 0.62, roughness: 0.33, side: THREE.DoubleSide, envMapIntensity: envIntensity, clearcoat: 0.15, clearcoatRoughness: 0.5 });
  const kn = knurlNormal().clone();
  kn.needsUpdate = true;
  kn.repeat.set(70, 3);
  const knurlMat = new THREE.MeshPhysicalMaterial({ color: 0x2c2e34, metalness: 0.7, roughness: 0.34, normalMap: kn, normalScale: new THREE.Vector2(2.2, 2.2), envMapIntensity: envIntensity });
  const lr = latheRings();
  const topMat = new THREE.MeshPhysicalMaterial({ color: 0x292b31, metalness: 0.7, roughness: 0.9, roughnessMap: lr, bumpMap: lr, bumpScale: 0.25, side: THREE.DoubleSide, envMapIntensity: envIntensity, clearcoat: 0.2, clearcoatRoughness: 0.4 });
  const inner = new THREE.MeshStandardMaterial({ color: 0x1b1c20, metalness: 0.6, roughness: 0.55, side: THREE.DoubleSide, envMapIntensity: envIntensity * 0.6 });
  const holeMat = new THREE.MeshBasicMaterial({ color: 0x020203 });
  const magnetMat = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 1, roughness: 0.22, envMapIntensity: envIntensity });

  // ——— body ———
  const R = GR.R, H = GR.H, rIn = GR.rIn, fy = GR.floorY;
  const body = new THREE.Group();
  const prof = [
    [0, 0.0], [25.8, 0.0], [27.3, 0.35], [27.9, 1.2], [28, 2.0],
    [28, 9.3], [27.55, 9.55], [27.55, 9.95], [28, 10.2],
    [28, 19.3], [27.55, 19.55], [27.55, 19.95], [28, 20.2],
    [28, 29.2], [27.75, 29.75], [27.2, 30], [25.2, 30], [24.75, 29.8], [rIn, 29.3],
    [rIn, fy + 0.6], [rIn - 0.4, fy], [3.6, fy], [3.6, fy + 0.7], [3.2, fy + 1.4], [1.8, fy + 1.6], [0, fy + 1.6],
  ];
  const bodyMesh = new THREE.Mesh(lathe(prof), anod);
  bodyMesh.castShadow = true; bodyMesh.receiveShadow = true;
  body.add(bodyMesh);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.06, R + 0.06, 6.2, 128, 1, true), knurlMat);
  band.position.y = 24.6; band.castShadow = true; band.receiveShadow = true;
  body.add(band);
  // floor teeth (rings) + holes
  const tooth = new THREE.ConeGeometry(1.15, 3.6, 4, 1);
  tooth.rotateY(Math.PI / 4);
  tooth.translate(0, 1.8, 0);
  const tMat = anod.clone(); tMat.flatShading = true;
  const rings = [[9.5, 7], [15.5, 11], [21, 15]];
  let nT = 0; rings.forEach(([, n]) => (nT += n));
  const teeth = new THREE.InstancedMesh(tooth, tMat, nT);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  let k = 0;
  rings.forEach(([r, n], ri) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + ri * 0.4;
      p.set(Math.cos(a) * r, fy, Math.sin(a) * r);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a);
      s.set(1, 0.9 + (i % 3) * 0.08, 0.7);
      teeth.setMatrixAt(k++, m4.compose(p, q, s));
    }
  });
  teeth.castShadow = true; teeth.receiveShadow = true;
  body.add(teeth);
  const holeG = new THREE.CircleGeometry(1, 20);
  holeG.rotateX(-Math.PI / 2);
  const holes = new THREE.InstancedMesh(holeG, holeMat, 9);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.2;
    p.set(Math.cos(a) * 12.5, fy + 0.03, Math.sin(a) * 12.5);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a);
    s.set(1.1, 1, 2.2);
    holes.setMatrixAt(i, m4.compose(p, q, s));
  }
  body.add(holes);
  group.add(body);

  // ——— lid (local origin = underside rim) ———
  const lid = new THREE.Group();
  const lprof = [
    [0, 1.3], [3.8, 1.3], [24.3, 1.3], [24.3, 0.4], [24.7, 0], [27.3, 0], [27.9, 0.5], [28, 1.2],
    [28, 11.2], [27.85, 11.9], [27.3, 12.3], [26.4, 12.42],
  ];
  const lidSide = new THREE.Mesh(lathe(lprof), anod);
  lidSide.castShadow = true; lidSide.receiveShadow = true;
  lid.add(lidSide);
  const topG = new THREE.CircleGeometry(26.45, 96);
  topG.rotateX(-Math.PI / 2);
  // slight dome
  const tp = topG.attributes.position.array;
  for (let i = 0; i < tp.length; i += 3) { const r = Math.hypot(tp[i], tp[i + 2]); tp[i + 1] = 12.42 + 0.22 * (1 - (r / 26.45) ** 2); }
  topG.computeVertexNormals();
  const top = new THREE.Mesh(topG, topMat);
  top.castShadow = true; top.receiveShadow = true;
  lid.add(top);
  const lband = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.06, R + 0.06, 7.4, 128, 1, true), knurlMat);
  lband.position.y = 6.2; lband.castShadow = true;
  lid.add(lband);
  const lteeth = new THREE.InstancedMesh(tooth, tMat, 7 + 11);
  k = 0;
  [[12.5, 7], [18.3, 11]].forEach(([r, n], ri) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + ri * 0.3;
      p.set(Math.cos(a) * r, 1.3, Math.sin(a) * r);
      q.setFromEuler(new THREE.Euler(Math.PI, -a, 0));
      s.set(1, 0.95, 0.7);
      lteeth.setMatrixAt(k++, m4.compose(p, q, s));
    }
  });
  lteeth.castShadow = true;
  lid.add(lteeth);
  const mag = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, 0.7, 32), magnetMat);
  mag.position.y = 0.95;
  lid.add(mag);
  group.add(lid);
  return { group, body, lid, mats: [anod, knurlMat, topMat, inner, holeMat, magnetMat, tMat], geos: [tooth, holeG, topG] };
}

// Grinder choreography. L: layout {g:[x,z], spout pass: uOfTau, x0, zAxis, kief}
export function makeGrinderPose(L, TL) {
  const Mb = new THREE.Matrix4(), Ml = new THREE.Matrix4();
  const q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const spoutLocal = new THREE.Vector3(0, GR.H - 0.5, GR.rIn - 0.4);
  const tilt = (98 * Math.PI) / 180;
  const pourY = 29, pourZ = L.zAxis - 1.5;
  const tmpV = new THREE.Vector3();
  // body origin for a given spout target and tilt (rotation about X then a bit of roll)
  const originFor = (sx, sy, sz, a, out) => {
    e.set(a, 0, 0); q.setFromEuler(e);
    tmpV.copy(spoutLocal).applyQuaternion(q);
    out.set(sx - tmpV.x, sy - tmpV.y, sz - tmpV.z);
  };
  const restO = new THREE.Vector3(L.g[0], 0, L.g[1]);
  const o1 = new THREE.Vector3(), o2 = new THREE.Vector3();
  function body(t, out) {
    let ax = 0, ay = 0, az = 0;
    const O = v;
    const grind = seg(t, TL.grind[0], TL.grind[1]);
    // "as if held": tiny wobble while grinding
    const hold = grind > 0 && grind < 1 ? Math.sin(grind * Math.PI) : 0;
    if (t < TL.lift[0]) {
      O.copy(restO);
      ay = -0.16 * Math.sin((t - TL.grind[0]) * Math.PI * 2 * 2.6) * hold;
      ax = 0.022 * Math.sin(t * 9.1) * hold; az = 0.018 * Math.sin(t * 7.3 + 1) * hold;
    } else if (t < TL.pour[0]) {
      const k = easeInOut(seg(t, TL.lift[0], TL.pour[0]));
      originFor(L.x0 + L.uOfTau(0), pourY, pourZ, tilt, o1);
      O.lerpVectors(restO, o1, k);
      O.y += Math.sin(k * Math.PI) * 14;
      ax = tilt * k;
    } else if (t < TL.pourEnd) {
      const tau = seg(t, TL.pour[0], TL.pour[1]);
      const tap = Math.max(0, Math.sin(t * Math.PI * 2 * 5.5)) ** 6 * 0.9;
      originFor(L.x0 + L.uOfTau(tau), pourY + tap, pourZ, tilt + Math.sin(t * 3.1) * 0.04, O);
      ax = tilt + Math.sin(t * 3.1) * 0.04; az = 0.05 * Math.sin(t * 2.3);
    } else {
      // kief pass: a quick hop back to the filter end, then a second sweep along the pile —
      // left to right, so the grinder's shadow (key light is top-left) runs ahead of the fresh kief
      let sx, sy = pourY, ex = 0;
      if (L.kief && t < TL.kief[1]) {
        const kk = seg(t, TL.kief[0], TL.kief[1]);
        const pre = seg(t, TL.pourEnd, TL.kief[0]);
        const xEnd = L.x0 + L.uOfTau(1), xK0 = L.x0 + L.kiefU[0], xK1 = L.x0 + L.kiefU[1];
        sx = kk > 0 ? lerp(xK0, xK1, kk) : lerp(xEnd, xK0, smooth(pre));
        sy = pourY - 4 * smooth(pre * 1.4) + (kk > 0 ? Math.max(0, Math.sin(t * Math.PI * 2 * 7)) ** 6 * 0.6 : Math.sin(pre * Math.PI) * 7);
        originFor(sx, sy, pourZ, tilt, O);
        ax = tilt;
      } else {
        const t0 = L.kief ? TL.kief[1] : TL.pourEnd;
        const k = easeIn(seg(t, t0, TL.exit[1]));
        const xs = L.kief ? L.x0 + L.kiefU[1] : L.x0 + L.uOfTau(1);
        originFor(xs, pourY - (L.kief ? 4 : 0), pourZ, tilt, o1);
        o2.set(L.exitTo[0], 120, L.exitTo[1]);
        O.lerpVectors(o1, o2, k);
        ax = tilt * (1 - easeOut(seg(t, t0, TL.exit[1])) * 0.7);
        ex = k;
      }
    }
    e.set(ax, ay, az); q.setFromEuler(e);
    out.compose(O, q, one);
    return out;
  }
  const lidTop = new THREE.Vector3(L.g[0], GR.H + 0.02, L.g[1]);
  function lid(t, out) {
    const O = v;
    let ax = 0, ay = 0;
    if (t < TL.close[0]) {
      // hovering open, teeth facing the camera
      const hov = Math.sin(t * 2.1) * 0.6;
      O.set(L.g[0] + 2, GR.H + 30 + hov, L.g[1] - 12);
      ax = -1.0;
    } else if (t < TL.close[1]) {
      const k = easeInOut(seg(t, TL.close[0], TL.close[1]));
      O.set(lerp(L.g[0] + 2, lidTop.x, k), lerp(GR.H + 30, lidTop.y, k), lerp(L.g[1] - 12, lidTop.z, k));
      ax = -1.0 * (1 - k);
    } else if (t < TL.open[0]) {
      O.copy(lidTop);
      const g = seg(t, TL.grind[0], TL.grind[1]);
      // back-and-forth strokes with a net turn
      ay = g > 0 ? 1.15 * Math.sin((t - TL.grind[0]) * Math.PI * 2 * 2.6) + g * 2.2 : 0;
      ax = 0.02 * Math.sin(t * 9.1) * (g > 0 && g < 1 ? 1 : 0);
    } else {
      const k = seg(t, TL.open[0], TL.open[1]);
      const ke = easeIn(k);
      O.set(lidTop.x + L.lidExit[0] * ke, lidTop.y + 8 * smooth(k * 3) + 150 * ke, lidTop.z + L.lidExit[1] * ke);
      ax = -2.1 * smooth(k * 1.6);
      ay = 2.2;
    }
    e.set(ax, ay, 0, "XYZ"); q.setFromEuler(e);
    out.compose(O, q, one);
    return out;
  }
  function spoutAt(t, out) {
    body(t, Mb);
    return out.copy(spoutLocal).applyMatrix4(Mb);
  }
  return { body, lid, spoutAt, spoutLocal, Mb, Ml };
}
