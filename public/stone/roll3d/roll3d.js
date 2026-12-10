// Stone Shop by GTR — real-time WebGL joint roll (prototype).
// Same public API as RollScene (roll.js): new RollScene3D(canvas, spec, {onPhase, onDone, inset}),
// resize(), skip(), light(), doPuff(), destroy(); phases via onPhase; sound via emit("roll:cue", …).
// No hands: objects animate themselves like a product video. Everything visual is a pure
// function of the timeline t (so skip/seek work and frame drops never break the physics).
import * as THREE from "./vendor/three.module.min.js";
import { STRAINS, ADDONS, SIZES, PAPERS, WRAPS, FILTERS, TOPPINGS } from "../data.js";
import { emit } from "../core.js";
import { clamp, lerp, seg, smooth, easeInOut, easeOut, rng } from "./lib/util.js";
import { walnutTexture, paperTextures, cardTexture, softSprite } from "./lib/textures.js";
import { Flower, buildAtlas, samplePalette, flowerMaterial } from "./lib/flower.js";
import { createPaper, deformPaper, PAPER_THK } from "./lib/paper.js";
import { createCrutch, updateCrutch } from "./lib/crutch.js";
import { buildGrinder, makeGrinderPose, GR } from "./lib/grinder.js";
import { buildTip, buildRope, buildGoldFlakes, rgb01 } from "./lib/extras.js";
import { supportsWebGL2 } from "./gate.js";

const CALM = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const strainById = (id) => STRAINS.find((s) => s.id === id);
const photoCard = (st) => (st && st.photo ? st.photo : null);

export { supportsWebGL2 };

// timeline (s) — mirrors the 2D scene's phase boundaries: grind <3.4, fill <5.6, addons <6.8, roll <10.6
const TL = {
  paper: [0.05, 0.95],
  nug: [0.3, 1.1], close: [1.08, 1.32], grind: [1.36, 3.26], open: [3.3, 3.85],
  cdrop: [1.25, 1.6], fold: [1.7, 2.55], croll: [2.6, 3.25],
  lift: [3.42, 3.75], pour: [3.75, 5.45], pourEnd: 5.5, kief: [5.7, 6.35], exit: [6.35, 6.95],
  taco: [6.8, 7.35], pinch: [7.35, 8.05], tuck: [8.05, 8.7], roll: [8.7, 9.95], seal: [9.95, 10.6],
  lift2: [10.6, 11.2], pack: [11.2, 12.1], twist: [12.1, 12.8], lay: [12.8, 13.4], top: [13.4, 14.5],
};
const TAPS = [0.3, 0.52, 0.74];

// ——— caches shared by every roll of the visit (the atlas only depends on which strains) ———
function mixEntries(sp) {
  const total = sp.strains.reduce((a, s) => a + s.g, 0) || 1;
  const entries = sp.strains.map((s) => ({ st: strainById(s.id), w: s.g / total })).filter((e) => e.st);
  if (!entries.length) entries.push({ st: STRAINS[3], w: 1 });
  return entries;
}
const atlasCache = new Map();
function atlasFor(entries) {
  const key = entries.map((e) => e.st.id).join("+");
  if (!atlasCache.has(key)) {
    const p = buildAtlas(entries.map((e) => ({ st: e.st, url: photoCard(e.st) })));
    p.catch(() => atlasCache.delete(key));
    if (atlasCache.size > 6) atlasCache.delete(atlasCache.keys().next().value);
    atlasCache.set(key, p);
  }
  return atlasCache.get(key);
}
let kiefP = null;
const kiefPalette = () => kiefP || (kiefP = samplePalette(new URL("../img/kief-card.webp", import.meta.url).href));

// Builder opened: bake what every roll needs (procedural textures, the photo atlas of the strains
// picked so far) in idle slices, so the stage starts without a pause. Safe to call repeatedly.
export function prewarm(spec) {
  const jobs = [() => walnutTexture(), () => cardTexture(), () => softSprite()];
  if (spec && spec.strains && spec.strains.length) jobs.push(() => atlasFor(mixEntries(spec)).catch(() => {}));
  if (spec && (spec.addons || []).includes("kief")) jobs.push(() => kiefPalette());
  const run = () => {
    const job = jobs.shift();
    if (!job) return;
    try { job(); } catch {}
    (window.requestIdleCallback || ((f) => setTimeout(f, 16)))(run, { timeout: 1200 });
  };
  run();
}

export class RollScene3D {
  constructor(canvas, spec, { onPhase, onDone, inset, insetBottom, quality, onFail } = {}) {
    this.c = canvas;
    this.spec = spec;
    this.inset = inset;
    this.insetBottom = insetBottom;
    this.onPhase = onPhase || (() => {});
    this.onDone = onDone || (() => {});
    this.onFail = onFail || (() => {});
    this.calm = CALM;
    this.speed = CALM ? 1.8 : 1;
    this.quality = quality ?? (CALM ? 0.6 : 1);
    this.dprScale = this.quality < 0.8 ? 0.8 : 1;
    this.t = 0; this.time = 0; this.phase = ""; this.done = false;
    this.lit = false; this.ignited = false; this.puff = 0; this.burn = 0; this.ashK = 0;
    this.lightT = null; this.puffT = null;
    this.hasTops = (spec.toppings || []).length > 0;
    this.T = this.hasTops ? TL.top[1] + 0.1 : TL.lay[1];
    this.ready = false; this.paused = false; this.frozen = null;
    this.stats = { frames: 0, ms: 0, worst: 0, hist: [] };
    this.buildRenderer();
    this.buildStage();
    this.resize();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
    this.onVis = () => {
      if (document.hidden) { cancelAnimationFrame(this.raf); this.raf = 0; }
      else if (!this.dead && !this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.loop); }
    };
    document.addEventListener("visibilitychange", this.onVis);
    // a lost context (GPU reset, too many tabs, iOS backgrounding) → the host continues in 2D
    this.onLost = (e) => { e.preventDefault(); if (!this.dead) { this.fail = "context lost"; this.onFail("context lost"); } };
    this.c.addEventListener("webglcontextlost", this.onLost);
    this.load().catch((e) => { console.error("roll3d load", e); this.fail = e; if (!this.dead) this.onFail("load failed"); });
  }

  // ——— renderer, camera, lights, counter ———
  buildRenderer() {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas: this.c, antialias: true, powerPreference: "high-performance", stencil: false }));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.setClearColor(0x0a0b0d, 1);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0a0b0d);
    this.camera = new THREE.PerspectiveCamera(26, 1, 20, 4000);
  }

  buildEnv() {
    // studio environment: warm softbox top-left, faint cool fill, thin red neon far behind
    const env = new THREE.Scene();
    env.background = new THREE.Color(0x050506);
    const box = (w, h, color, k, x, y, z) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }));
      m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m); return m;
    };
    box(5, 4, 0xffd9b0, 9, -5, 6, -6.5); // far enough back that its lacquer reflection sits behind the action, not under the UI
    box(8, 2, 0x8fa3b8, 0.5, 9, 2.5, 4);
    box(4, 4, 0xffe8cc, 0.8, 0, 9, 4);
    const neon = new THREE.Mesh(new THREE.BoxGeometry(18, 0.12, 0.12), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2a1a).multiplyScalar(14) }));
    neon.position.set(0, 6.4, -7.5); env.add(neon);
    const pm = new THREE.PMREMGenerator(this.renderer);
    const rt = pm.fromScene(env, 0.035);
    pm.dispose();
    env.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    this.envRT = rt;
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = 0.42;
  }

  buildStage() {
    const sp = this.spec, U = (this.U = { uTime: { value: 0 }, uKeyDir: { value: new THREE.Vector3(0, 1, 0) }, uGlint: { value: 1 }, uWet: { value: 0 }, uBurnU: { value: 1e3 }, uPileAO: { value: 0 }, uPileZ: { value: 0 }, uPileW: { value: new THREE.Vector2(6, 0.1) }, uPaperGlow: { value: 0.035 }, uKeyCol: { value: new THREE.Vector3(1, 0.86, 0.72) }, uRolled: { value: 0 }, uTopA: { value: new THREE.Vector4(0, 0, 0, 0) }, uAx: { value: new THREE.Vector4() }, uTopR: { value: new THREE.Vector2() } });
    this.buildEnv();
    // ——— joint geometry (mm) ———
    const size = SIZES.find((s) => s.id === sp.size) || SIZES[2];
    const paper = sp.method === "blunt" ? WRAPS.find((w) => w.id === sp.paper) || WRAPS[0] : PAPERS.find((p) => p.id === sp.paper) || PAPERS[0];
    const L = size.len, Rr = size.r;
    const cone = sp.method === "cone" || sp.method === "spliff";
    const r1 = cone ? Rr * 1.18 : Rr;
    // mouth end as in the 2D geometry: a cone narrows to 0.72 R, a straight joint keeps R
    const rMouth = cone ? Math.max(2.7, Rr * 0.72) : Rr - 0.17;
    const filter = (this.filter = FILTERS.some((f) => f.id === sp.filter) ? sp.filter : "crutch");
    const Lf = filter === "none" ? 1.5 : 18;
    const J = (this.J = { L, Lf, paper, paperY: 0.3, tail: 0 });
    J.x0 = -L / 2;
    // the filter's radius decides the narrow end (card crutch: as rolled; solid tips: by design)
    this.hasCrutch = filter === "crutch" || filter === "spiral";
    const tmpCrutch = this.hasCrutch ? createCrutch(J, cardTexture(), { r: rMouth, spiral: filter === "spiral" }) : null;
    const rc = this.hasCrutch ? tmpCrutch.rOuter + 0.05 : rMouth;
    const rStart = cone ? rc + 0.12 : Math.max(rc + 0.12, Rr);
    J.uMix0 = Lf + 0.3; J.uMix1 = L - 7.5; J.uTw0 = J.uMix1 - 3.2; // ~1 cm of empty paper for the twist (the pack sinks the mix ~3.5 mm)
    J.rRope = 0.85 + Rr * 0.06; // twisted tail radius
    J.rho = (u) => (u <= Lf ? rc : u <= J.uMix0 ? lerp(rc, rStart, (u - Lf) / 0.3) : lerp(rStart, r1, Math.pow(clamp((u - J.uMix0) / (J.uMix1 - J.uMix0), 0, 1.15), 0.95)));
    J.rhoPaper = (u) => J.rho(Math.min(u, J.uMix1 + 3)) + 0.06;
    J.Wp = clamp(2 * Math.PI * (r1 + 0.1) * 1.24, 44, 66);
    // near flap (crease → near edge) is the same everywhere: the paper stays a true rectangle;
    // a cone's narrow end simply gets more turns of paper (as with a real hand-rolled cone)
    const vtC = Math.min(J.Wp * 0.54, 2 * Math.PI * J.rhoPaper(J.uMix1) * 0.82);
    J.vt = () => vtC;
    // mean distance rolled (for core translation / rotation)
    let D = 0, n = 0, rm = 0;
    for (let u = 0; u <= L; u += 2) { D += J.Wp - J.vt(u); rm += J.rhoPaper(u); n++; }
    J.D = D / n; J.rhoMean = rm / n;
    // ——— layout (portrait: grinder above the paper; landscape: to the left) ———
    const r = this.c.getBoundingClientRect();
    const portrait = (this.portrait = r.height >= r.width * 0.95);
    J.zAxis = portrait ? 4 : 2;
    this.finYaw = portrait ? 0.36 : 0.2; // finished joint: a gentle diagonal (more of it in a tall frame)
    const gz = J.zAxis - (J.Wp - J.vt(0)) - GR.R - 9;
    this.layout = portrait
      ? { g: [6, gz], lidExit: [-90, -60], exitTo: [10, gz - 90], box: [-60, 60, gz - GR.R - 6, J.zAxis + J.vt(L) + 2] }
      : { g: [-L / 2 - GR.R - 16, J.zAxis - 22], lidExit: [-110, -40], exitTo: [-140, -60], box: [-L / 2 - 2 * GR.R - 22, 62, J.zAxis - 70, J.zAxis + J.vt(L) + 2] };
    // ——— sweep along the crease: slower at the far end → cone-shaped pile ———
    const cdf = [], NS = 200;
    let acc = 0;
    for (let i = 0; i <= NS; i++) { const u = lerp(J.uMix0, J.uMix1, i / NS); acc += J.rho(u) ** 2; cdf.push(acc); }
    const uOfTau = (tau) => {
      const target = tau * acc;
      let i = 0; while (i < NS && cdf[i] < target) i++;
      return lerp(J.uMix0, J.uMix1, i / NS);
    };
    this.layout.uOfTau = uOfTau;
    this.layout.x0 = J.x0; this.layout.zAxis = J.zAxis;
    this.layout.kief = (sp.addons || []).includes("kief");
    this.layout.kiefU = [J.uMix0 + 6, J.uMix1 - 5];
    // joint axis for the topping patterns: rolled position, radius ≈ linear along the body
    const rB = (J.rho(J.uMix1) - J.rho(J.uMix0)) / (J.uMix1 - J.uMix0);
    U.uAx.value.set(J.zAxis - J.D, J.rho(J.uMix0) - rB * J.uMix0 + 0.1, rB, J.rhoMean);
    U.uTopR.value.set(J.Lf + 0.8, J.uMix1 + 1);
    // ——— lights ———
    const key = (this.key = new THREE.SpotLight(0xffe0c2, 5.6, 0, 0.33, 1.0, 0));
    key.position.set(-210, 380, -170);
    if (!portrait) key.angle = 0.38; // wide frames: a larger pool so its edge stays out of shot
    key.castShadow = true;
    key.shadow.mapSize.set(this.quality < 0.8 ? 1024 : 2048, this.quality < 0.8 ? 1024 : 2048);
    key.shadow.camera.near = 250; key.shadow.camera.far = 800;
    key.shadow.bias = -0.00012; key.shadow.normalBias = 0.04; key.shadow.radius = 3.2;
    key.target.position.set(0, 0, J.zAxis - 10);
    this.scene.add(key, key.target);
    // soft fill from the camera side so faces turned away from the key (taco walls) still read
    const fillS = (this.fillS = new THREE.SpotLight(0xf2ebe2, 0.85, 0, 0.3, 1.0, 0));
    fillS.position.set(230, 260, 420);
    fillS.target.position.set(0, 0, J.zAxis);
    this.scene.add(fillS, fillS.target);
    const rim = new THREE.DirectionalLight(0xff3b2a, 0.5);
    rim.position.set(60, 90, -300);
    this.scene.add(rim);
    const fill = new THREE.HemisphereLight(0x8a96a6, 0x1a120c, 0.12);
    this.scene.add(fill);
    // ——— counter: dark walnut with lacquer ———
    const wal = walnutTexture();
    wal.repeat.set(3, 6);
    const cm = new THREE.MeshPhysicalMaterial({ map: wal, bumpMap: wal, bumpScale: 0.35, roughness: 0.64, metalness: 0, clearcoat: 0.3, clearcoatRoughness: 0.42, envMapIntensity: 0.6 });
    cm.onBeforeCompile = (sh) => {
      sh.uniforms.uFocus = { value: new THREE.Vector3(0, 0, J.zAxis - 10) };
      sh.uniforms.uVig = { value: new THREE.Vector2(105, 0.2) };
      this.counterShader = sh;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vW;").replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
      // cheap depth-of-field: texture LOD bias grows with distance from the focus plane
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vW; uniform vec3 uFocus; uniform vec2 uVig;\nfloat dofBias(){ return clamp((length(vW.xz - uFocus.xz) - 70.0) / 45.0, 0.0, 3.5); }")
        // low-key falloff away from the action (also tames the lacquer's env reflection near the UI)
        .replace("#include <opaque_fragment>", "{ vec2 dd = (vW.xz - uFocus.xz) / vec2(uVig.x * 1.3, uVig.x * (vW.z > uFocus.z ? 0.72 : 1.0)); outgoingLight *= mix(uVig.y, 1.0, exp(-dot(dd, dd))); }\n#include <opaque_fragment>")
        .replace("#include <map_fragment>", "#ifdef USE_MAP\n vec4 sampledDiffuseColor = texture2D( map, vMapUv, dofBias() );\n diffuseColor *= sampledDiffuseColor;\n#endif");
    };
    const counter = (this.counter = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), cm));
    counter.rotation.x = -Math.PI / 2;
    counter.receiveShadow = true;
    this.scene.add(counter);
    this.scene.fog = new THREE.Fog(0x0a0b0d, 400, 900);
    // ——— joint root: paper, crutch, flower, pen, ember live here ———
    const root = (this.root = new THREE.Group());
    root.matrixAutoUpdate = false;
    this.scene.add(root);
    const pm = paperTextures(paper, J.Wp, J.vt(0));
    this.paper = createPaper(J, pm, U);
    root.add(this.paper.mesh);
    this.crutch = tmpCrutch;
    if (this.hasCrutch) root.add(this.crutch.mesh);
    this.tip = ["glass", "wood", "carbon"].includes(filter) ? buildTip(filter, rc, Lf) : null;
    if (this.tip) root.add(this.tip);
    // grinder
    this.grinder = buildGrinder(2.4);
    this.scene.add(this.grinder.group);
    this.gpose = makeGrinderPose(this.layout, TL);
    this.gpose.body(0, this.gpose.Mb);
    // pen
    this.pen = this.buildPen();
    root.add(this.pen);
    this.pen.visible = false;
    this.buildEmber();
    // ——— recipe extras: concentrate ropes inside, toppings outside ———
    this.tops = (sp.toppings || []).filter((id) => TOPPINGS.some((x) => x.id === id));
    this.ropesIn = (sp.addons || []).map((id) => ADDONS.find((a) => a.id === id)).filter((a) => a && a.rail).map((a, i) => {
      const r = buildRope(a.rail, clamp(J.rhoMean * 0.13, 0.55, 0.95), 64, { gloss: a.id === "rosin" ? 0.18 : 0.3, sugar: a.id === "resin" ? 1 : 0 });
      root.add(r.mesh); r.mesh.visible = false; r.k = i; return r;
    });
    if (this.tops.includes("rails")) { this.railOut = buildRope("#f2a52c", 0.62, 120, { gloss: 0.14 }); root.add(this.railOut.mesh); this.railOut.mesh.visible = false; }
    if (this.tops.includes("gold")) { this.gold = buildGoldFlakes(Math.round(30 * L / 110)); root.add(this.gold.mesh); this.gold.mesh.visible = false; }
    this.U.uPileZ.value = J.zAxis;
    const w0 = J.rho(J.uMix0) * 1.9, w1 = J.rho(J.uMix1) * 1.9;
    this.U.uPileW.value.set(w0 - (w1 - w0) / (J.uMix1 - J.uMix0) * J.uMix0, (w1 - w0) / (J.uMix1 - J.uMix0));
    // initial state
    this.update(0, 0);
  }

  buildPen() {
    const g = new THREE.Group();
    const prof = [[0, 0], [3.2, 0], [3.7, 0.25], [3.95, 0.8], [4.0, 1.6], [4.0, 118], [3.4, 128], [1.2, 134], [0.4, 135], [0, 135]].map(([r, y]) => new THREE.Vector2(r, y));
    const body = new THREE.Mesh(new THREE.LatheGeometry(prof, 48), new THREE.MeshPhysicalMaterial({ color: 0x0b0b0d, roughness: 0.3, metalness: 0.1, clearcoat: 0.7, clearcoatRoughness: 0.2 }));
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(4.08, 4.08, 2.2, 48, 1, true), new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 1, roughness: 0.25 }));
    ring.position.y = 9;
    body.castShadow = true; ring.castShadow = true;
    g.add(body, ring);
    g.rotation.z = -Math.PI / 2; // lathe +Y → +X
    return g;
  }

  buildEmber() {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: this.U.uTime, uHeat: { value: 0 } },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: `varying vec2 vUv; uniform float uTime, uHeat;
        float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        void main(){
          vec2 p = vUv * 2.0 - 1.0; float r = length(p);
          if (r > 1.0) discard;
          float k = n(p * 5.0 + uTime * 0.7) * 0.6 + n(p * 11.0 - uTime * 1.3) * 0.4;
          float cracks = smoothstep(0.35, 0.75, k);
          float edge = smoothstep(1.0, 0.75, r);
          vec3 ash = vec3(0.23, 0.22, 0.21);
          vec3 hot = mix(vec3(0.75, 0.08, 0.02), vec3(1.0, 0.55, 0.12), cracks);
          float glow = uHeat * (0.45 + 0.55 * cracks) * (0.85 + 0.15 * sin(uTime * 17.0 + k * 9.0));
          vec3 col = mix(ash * (0.6 + k * 0.6), hot * (0.8 + glow * 1.6), clamp(glow * edge * 1.2, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }`,
      side: THREE.DoubleSide,
    });
    const disc = (this.ember = new THREE.Mesh(new THREE.CircleGeometry(1, 40), mat));
    disc.rotation.y = Math.PI / 2;
    disc.visible = false;
    this.root.add(disc);
    // ash column: grows past the burning ring while it smoulders; flickAsh() knocks it off
    const prof = [[0, 0], [1.02, 0], [1.04, 0.35], [1.0, 0.72], [0.93, 0.88], [0.72, 0.97], [0.38, 1], [0, 1]].map(([x, y]) => new THREE.Vector2(x, y));
    const ashMat = new THREE.MeshStandardMaterial({ color: 0x9a958d, roughness: 1, metalness: 0 });
    this.ashU = { uHeat: mat.uniforms.uHeat, uLen: { value: 1 }, uTime: this.U.uTime };
    ashMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.ashU);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vAUv;").replace("#include <uv_vertex>", "#include <uv_vertex>\nvAUv = uv;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", `#include <common>
          varying vec2 vAUv; uniform float uHeat, uLen, uTime;
          float ah(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }`)
        .replace("#include <map_fragment>", `#include <map_fragment>
          float mm = vAUv.y * uLen;
          float ring = smoothstep(0.55, 1.0, sin(mm * 4.2 + ah(floor(vec2(vAUv.x * 30.0, mm * 3.0))) * 1.5));
          diffuseColor.rgb *= (0.78 + 0.4 * ah(floor(vec2(vAUv.x * 90.0, mm * 9.0)))) * (1.0 - 0.32 * ring) * mix(1.12, 0.8, vAUv.y);`)
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
          float base = exp(-mm / 0.55) * uHeat * (0.8 + 0.2 * sin(uTime * 11.0 + vAUv.x * 40.0));
          totalEmissiveRadiance += vec3(1.0, 0.3, 0.05) * base * 2.2;`);
    };
    ashMat.customProgramCacheKey = () => "ash-v1";
    const ash = (this.ash = new THREE.Mesh(new THREE.LatheGeometry(prof, 28), ashMat));
    ash.rotation.z = -Math.PI / 2; // lathe +Y → +X (along the joint)
    ash.castShadow = true; ash.receiveShadow = true; ash.visible = false;
    this.root.add(ash);
    const NF = (this.flakeN = 26);
    const fm = (this.flakes = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0x6f6b66, roughness: 1, flatShading: true }), NF));
    fm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    fm.castShadow = true; fm.receiveShadow = true; fm.frustumCulled = false; fm.visible = false;
    this.flakeP = new Float32Array(NF * 7); // x y z vx vy vz size
    this.flakeL = new Float32Array(NF).fill(-1);
    this.scene.add(fm);
    const glow = (this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softSprite(), color: 0xff6a1e, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 })));
    glow.scale.set(16, 16, 1);
    this.scene.add(glow);
    const flame = (this.flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: softSprite(), color: 0xffb347, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 })));
    this.scene.add(flame);
    const pl = (this.emberLight = new THREE.PointLight(0xff6a24, 0, 90, 0));
    this.scene.add(pl);
    // "tap the tip": pulsing GTR-red ring past the tip once the joint is ready (same cue as the 2D scene)
    const rc = document.createElement("canvas"); rc.width = rc.height = 128;
    const rg = rc.getContext("2d"); rg.strokeStyle = "#fff"; rg.lineWidth = 7; rg.beginPath(); rg.arc(64, 64, 56, 0, Math.PI * 2); rg.stroke();
    const ringTex = new THREE.CanvasTexture(rc);
    const hint = (this.hint = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTex, color: 0xff3427, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false, opacity: 0 })));
    hint.renderOrder = 10; hint.visible = false;
    this.scene.add(hint);
    // thin smoke: soft points simulated on the CPU
    const N = (this.smokeN = CALM ? 40 : 90);
    const g = new THREE.BufferGeometry();
    this.smokeP = new Float32Array(N * 3); this.smokeA = new Float32Array(N); this.smokeS = new Float32Array(N);
    this.smokeV = new Float32Array(N * 4); this.smokeLife = new Float32Array(N).fill(-1);
    g.setAttribute("position", new THREE.BufferAttribute(this.smokeP, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aA", new THREE.BufferAttribute(this.smokeA, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aS", new THREE.BufferAttribute(this.smokeS, 1).setUsage(THREE.DynamicDrawUsage));
    const sm = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: softSprite() }, uScale: { value: 400 } },
      vertexShader: "attribute float aA; attribute float aS; varying float vA; uniform float uScale; void main(){ vA = aA; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = aS * uScale / -mv.z; gl_Position = projectionMatrix * mv; }",
      fragmentShader: "uniform sampler2D uMap; varying float vA; void main(){ float a = texture2D(uMap, gl_PointCoord).a * vA; if (a < 0.003) discard; gl_FragColor = vec4(vec3(0.74, 0.76, 0.8) * a, a); }",
      transparent: true, depthWrite: false, blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.smokeMat = sm;
    const pts = (this.smoke = new THREE.Points(g, sm));
    pts.frustumCulled = false;
    this.scene.add(pts);
  }

  // ——— async assets: photo atlas, nugs, flower particles ———
  async load() {
    const sp = this.spec;
    const total = sp.strains.reduce((a, s) => a + s.g, 0) || 1;
    const entries = mixEntries(sp);
    const atlasP = atlasFor(entries);
    const kiefP = (sp.addons || []).includes("kief") ? kiefPalette() : Promise.resolve(null);
    const timeout = new Promise((res) => setTimeout(() => res("timeout"), 4000));
    let atlas = await Promise.race([atlasP, timeout]);
    if (atlas === "timeout") atlas = await buildAtlas(entries.map((e) => ({ st: e.st, url: null })));
    const kiefPal = await kiefP;
    if (this.dead) return;
    this.atlas = atlas;
    this.flowerMat = flowerMaterial(atlas.tex, this.U);
    this.plainMat = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0, envMapIntensity: 0.7 });
    const J = this.J;
    this.wetMat = new THREE.MeshStandardMaterial({ roughness: 0.12, metalness: 0, envMapIntensity: 1.6, transparent: true, opacity: 0.85 });
    const adds = (sp.addons || []).map((id) => ADDONS.find((a) => a.id === id)).filter((a) => a && a.dot && a.id !== "kief").map((a) => ({ id: a.id, c: a.dot.c }));
    this.flower = new Flower(J, {
      quality: this.quality, strains: entries, kief: (sp.addons || []).includes("kief"), kiefPal, atlas, material: this.flowerMat, plainMaterial: this.plainMat,
      wetMaterial: this.wetMat, adds, tobacco: sp.method === "spliff" ? clamp((+sp.tobacco || 30) / 100, 0.1, 0.7) : 0,
    });
    const tmp = new THREE.Vector3();
    this.flower.schedule({
      pour: TL.pour, kief: TL.kief, gravity: 2600,
      spoutLocal: [this.gpose.spoutLocal.x, 0, this.gpose.spoutLocal.z],
      chamberY: GR.floorY + 0.4,
      uOfTau: this.layout.uOfTau,
      spoutAt: (t, out) => this.gpose.spoutAt(t, out),
    });
    for (const m of this.flower.meshes) this.root.add(m);
    // nugs: whole buds (photo-textured clusters) dropped into the open grinder
    const nugMats = entries.map((e, i) => {
      const m = this.flowerMat.clone();
      m.onBeforeCompile = this.flowerMat.onBeforeCompile;
      m.customProgramCacheKey = this.flowerMat.customProgramCacheKey;
      return m;
    });
    const nugGeo = this.flower.geos.chunk.clone();
    const tiles = new Float32Array(1);
    nugGeo.setAttribute("aTile", new THREE.InstancedBufferAttribute(tiles, 1));
    const Rn = rng(31);
    const nN = clamp(Math.round(total * 2.5), 2, 4);
    this.nugs = new THREE.InstancedMesh(nugGeo, this.flowerMat, nN);
    const tl = new Float32Array(nN);
    for (let i = 0; i < nN; i++) { const e = i % entries.length; tl[i] = atlas.lists[e][Math.floor(Rn() * atlas.lists[e].length)]; }
    nugGeo.setAttribute("aTile", new THREE.InstancedBufferAttribute(tl, 1));
    this.nugs.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(nN * 3).fill(0.95), 3);
    this.nugData = [];
    for (let i = 0; i < nN; i++) this.nugData.push({ s: 12 + Rn() * 5, dx: (Rn() - 0.5) * 20, dz: (Rn() - 0.5) * 16, rx: Rn() * 6, ry: Rn() * 6, land: TL.nug[0] + 0.25 + i * ((TL.nug[1] - TL.nug[0] - 0.3) / Math.max(1, nN - 1)) });
    this.nugs.castShadow = true; this.nugs.receiveShadow = true; this.nugs.frustumCulled = false;
    this.scene.add(this.nugs);
    nugMats.forEach((m) => m.dispose());
    this.buildCues();
    this.ready = true;
    this.readyAt = performance.now();
    // compile shaders before the first animated frame (avoids a hitch mid-roll)
    try { this.renderer.compile(this.scene, this.camera); } catch {}
    if (this.skipReq) this.skip();
  }

  buildCues() {
    const sp = this.spec, C = [], v = this.speed;
    const at = (time, name, data) => C.push([time, name, data]);
    at(0.12, "paper");
    for (const nd of this.nugData) at(nd.land, "drop");
    at(1.3, "lid");
    for (let x = 1.36; x < 3.26; x += 0.085) at(x, "crunch", { k: 1 - ((x - 1.3) / 2) * 0.6 });
    at(3.3, "lidOpen");
    if (this.filter === "crutch") for (let k = 0; k < 4; k++) at(TL.fold[0] + (TL.fold[1] - TL.fold[0]) * (k * 0.2125 + 0.2), "fold");
    if (this.hasCrutch) at(TL.croll[0], "rustle", { dur: 0.55 / v, k: 0.45 });
    if (this.tip) at(TL.cdrop[1] - 0.02, "tip", { glass: this.filter === "glass" });
    at(TL.pour[0], "pour", { dur: (TL.pour[1] - TL.pour[0] + 0.3) / v }); at(TL.pourEnd + 0.2, "pourEnd");
    if ((sp.addons || []).length) at(TL.kief[0], "sprinkle", { dur: (TL.kief[1] - TL.kief[0]) / v });
    at(TL.taco[0], "rustle", { dur: 0.55 / v, k: 0.45 });
    at(TL.pinch[0], "rustle", { dur: 0.7 / v, k: 0.6 });
    at(TL.tuck[0], "rustle", { dur: 0.65 / v, k: 0.8 });
    at(TL.roll[0], "rustle", { dur: 1.25 / v, k: 1 });
    at(TL.seal[0], "lick"); at(10.45, "seal"); at(TL.lift2[0] + 0.02, "lift");
    TAPS.forEach((u) => at(TL.pack[0] + (TL.pack[1] - TL.pack[0]) * u, "tap"));
    at(TL.twist[0], "twist", { dur: (TL.twist[1] - TL.twist[0]) / v });
    if (this.hasTops) at(TL.top[0] + 0.05, "sparkle");
    at(this.T, "done");
    C.sort((a, b) => a[0] - b[0]);
    this.cues = C; this.cueI = 0;
  }

  cue(name, data) { emit("roll:cue", { name, scene: this, ...(data || {}) }); }
  setPhase(p) { if (p !== this.phase) { this.phase = p; this.onPhase(p); } }

  // ——— public API ———
  resize() {
    // dprCap comes from shell.js (pixel budget, lowered if frames are late); dprScale from setQuality
    const dpr = Math.max(0.75, (this.dprCap || Math.min(2, window.devicePixelRatio || 1)) * this.dprScale);
    const r = this.c.getBoundingClientRect();
    this.W = Math.max(1, r.width); this.H = Math.max(1, r.height);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.W, this.H, false);
    this.fitCamera();
    if (this.smokeMat) this.smokeMat.uniforms.uScale.value = (this.H * dpr * this.camera.projectionMatrix.elements[5]) / 2;
  }
  draw() { this.render(); }
  skip() {
    if (this.done) return;
    if (!this.ready) { this.skipReq = true; return; }
    this.t = this.T - 0.01;
    while (this.cueI < this.cues.length && this.cues[this.cueI][0] <= this.t) this.cueI++;
    this.cue("skip");
  }
  light() {
    if (this.lit) return;
    this.lit = true; this.lightT = 0;
    this.cue("light");
  }
  doPuff() {
    if (!this.lit) this.light();
    if (this.lightT != null && this.lightT < 0.84) this.lightT = 0.84;
    if (this.puffT == null || this.puffT > 1.3) { this.puffT = 0; this.cue("puff", { dur: 1.1 }); }
  }
  canFlick() { return this.done && this.ignited && this.ashK > 0.24; }
  flickAsh() {
    if (!this.canFlick()) return false;
    // the column breaks off and crumbles onto the counter (knock: see rootAt)
    const J = this.J, u = this.burnFront ?? J.L, r = J.rho(Math.min(u, J.uMix1));
    const at = this._fa || (this._fa = new THREE.Vector3()), tmp = this._fb || (this._fb = new THREE.Vector3());
    const n = Math.min(this.flakeN, Math.round((this.calm ? 6 : 12) + this.ashK * 8));
    for (let k = 0, i = 0; i < this.flakeN && k < n; i++) {
      if (this.flakeL[i] >= 0 && k < n - 4) continue; // reuse settled flakes last
      const f = Math.random();
      this.tipLocal(at, this.ashLen * f + 0.2);
      at.y += (Math.random() - 0.5) * r; at.z += (Math.random() - 0.5) * r;
      at.applyMatrix4(this.root.matrix);
      const o = i * 7;
      tmp.set(14 + Math.random() * 26, 4 + Math.random() * 10, (Math.random() - 0.5) * 22).applyAxisAngle(this._yAx || (this._yAx = new THREE.Vector3(0, 1, 0)), this.finYaw);
      this.flakeP.set([at.x, at.y, at.z, tmp.x, tmp.y, tmp.z, r * (0.12 + Math.random() * 0.22) * (0.6 + Math.min(1, this.ashK) * 0.6)], o);
      this.flakeL[i] = 0; k++;
    }
    this.flakes.visible = true;
    this.ashK = 0.1;
    this.flickT = 0;
    this.cue("ash");
    return true;
  }
  // lighter rendering for slow devices: fewer pixels, a smaller shadow map, no fine crumbs
  setQuality(q) {
    if (q >= this.quality) return;
    this.quality = q;
    this.dprScale = 0.75;
    const sm = this.key.shadow;
    if (sm.mapSize.x > 1024) { sm.mapSize.set(1024, 1024); sm.map?.dispose(); sm.map = null; }
    for (const m of this.flower?.meshes || []) if (m.name === "flower-crumb" || m.name === "flower-pistil") m.count = Math.ceil(m.count * 0.5);
    this.resize();
  }
  destroy() {
    if (this.dead) return;
    this.dead = true;
    cancelAnimationFrame(this.raf);
    document.removeEventListener("visibilitychange", this.onVis);
    this.c.removeEventListener("webglcontextlost", this.onLost);
    if (!this.silent) this.cue("stop");
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { for (const k in m) if (m[k] && m[k].isTexture) m[k].dispose(); m.dispose(); });
    });
    this.flower?.dispose();
    this.atlas?.tex.dispose();
    this.envRT?.dispose();
    this.renderer.dispose();
    // release the GPU context now (browsers cap live contexts; GC may take a while)
    try { if (!this.renderer.getContext().isContextLost()) this.renderer.forceContextLoss(); } catch {}
  }
  // test hook: freeze the timeline at t (screenshots)
  seek(t) { this.frozen = t; if (this.ready) { this.t = t; while (this.cueI < this.cues.length && this.cues[this.cueI][0] <= t) this.cueI++; } }

  // ——— camera: a product-video 3/4 view that follows the action ———
  // Five shots (grinder + paper, paper while filling, rolling, the lifted joint, the finished joint);
  // each is fitted into the calm band between the title and the bottom strip on resize, and the
  // camera eases between them at phase changes (reduced motion: straight cuts).
  shotList(portrait) {
    const J = this.J, L = this.layout, V = (x, y, z) => new THREE.Vector3(x, y, z);
    const box = (x0, x1, z0, z1, y1) => { const p = []; for (const x of [x0, x1]) for (const z of [z0, z1]) for (const y of [0, y1]) p.push(V(x, y, z)); return p; };
    const zIn = J.zAxis + J.vt(0), zOut = J.zAxis - (J.Wp - J.vt(0)), zc = J.zAxis - J.D;
    const R1 = J.rho(J.uMix1);
    // joint points in root space at time t (the root moves during lift / lay)
    const jointPts = (t, pad) => {
      const M = this._mS || (this._mS = new THREE.Matrix4());
      this.rootAt(t, M);
      const pts = [];
      for (const [u, r] of [[0, J.rho(0)], [J.L * 0.5, J.rho(J.L * 0.5)], [J.L + J.tail, R1 * 0.6]]) for (const dy of [-1, 1]) for (const dz of [-1, 1]) pts.push(V(J.x0 + u, J.rho(Math.min(u, J.uMix1)) + dy * (r + pad), zc + dz * (r + pad)).applyMatrix4(M));
      for (const p of pts.slice()) pts.push(V(p.x, 0, p.z)); // its contact shadow on the counter
      return pts;
    };
    const deg = Math.PI / 180;
    const fw = portrait ? [0.92, 0.8, 0.8, 0.8, 0.78] : [0.9, 0.62, 0.6, 0.5, 0.54];
    return [
      { t: 0, pts: box(L.box[0], L.box[1], L.box[2], L.box[3], portrait ? 34 : 40), el: 61 * deg, az: -9 * deg, fw: fw[0], ty: 6 },
      { t: 4.5, pts: box(J.x0 - 2, J.x0 + J.L + 2, zOut - 1, zIn + 1, portrait ? 18 : 30), el: 60 * deg, az: -8 * deg, fw: fw[1], ty: 4 },
      { t: 8.6, pts: box(J.x0 - 2, J.x0 + J.L + 3, zc - J.rhoMean * 2, zIn - 4, 14), el: 57 * deg, az: -8 * deg, fw: fw[2], ty: 3 },
      { t: 11.7, pts: jointPts(11.7, 3), el: 52 * deg, az: -10 * deg, fw: fw[3], ty: 12 },
      { t: TL.lay[1] + 0.01, pts: jointPts(TL.lay[1] + 0.01, 2.5), el: 50 * deg, az: -11 * deg, fw: fw[4], ty: 2 },
    ];
  }
  fitCamera() {
    const cam = this.camera, W = this.W, H = this.H;
    const portrait = H >= W * 0.95;
    cam.fov = portrait ? 24 : 22;
    cam.aspect = W / H;
    cam.clearViewOffset();
    cam.updateProjectionMatrix();
    // debug/test hook: explicit camera (pos x,y,z, target x,y,z, fov) — used for close-up checks
    const ov = typeof window !== "undefined" && window.__camOverride;
    if (ov) {
      cam.fov = ov[6] || 20; cam.position.set(ov[0], ov[1], ov[2]); cam.lookAt(ov[3], ov[4], ov[5]);
      cam.near = 5; cam.far = 3000; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
      this.camDist = cam.position.length(); this.scene.fog.near = 2000; this.scene.fog.far = 4000;
      this.shots = null;
      return;
    }
    const top = clamp(this.inset ? +this.inset() || 0 : H * 0.15, H * 0.08, H * 0.4) + H * 0.02;
    const bot = H - clamp(this.insetBottom ? +this.insetBottom() || 0 : H * 0.2, 0, H * 0.4) - H * 0.01;
    const v = new THREE.Vector3(), tgt = new THREE.Vector3(), dir = new THREE.Vector3();
    const fit = (s) => {
      // aim at the centre of the shot's points, then find the distance where they fit the band
      tgt.set(0, 0, 0);
      for (const p of s.pts) tgt.add(p);
      tgt.divideScalar(s.pts.length); tgt.y = s.ty;
      dir.set(Math.sin(s.az) * Math.cos(s.el), Math.sin(s.el), Math.cos(s.az) * Math.cos(s.el));
      const measure = (d) => {
        cam.position.copy(tgt).addScaledVector(dir, d);
        cam.lookAt(tgt);
        cam.updateMatrixWorld();
        let a = Infinity, b = -Infinity, c = Infinity, e = -Infinity;
        for (const p of s.pts) { v.copy(p).project(cam); a = Math.min(a, v.x); b = Math.max(b, v.x); c = Math.min(c, v.y); e = Math.max(e, v.y); }
        return [a, b, c, e];
      };
      const availH = ((bot - top) / H) * 2 * 0.94, availW = 2 * s.fw;
      let lo = 40, hi = 5000;
      for (let i = 0; i < 36; i++) {
        const mid = (lo + hi) / 2, [a, b, c, e] = measure(mid);
        if (b - a <= availW && e - c <= availH) hi = mid; else lo = mid;
      }
      const [a, b, c, e] = measure(hi);
      // lens shift (in NDC, so it survives a resize blend): the shot sits mid-band, centred
      const wantY = 1 - (top + bot) / H;
      return { x: tgt.x, y: tgt.y, z: tgt.z, d: hi, el: s.el, az: s.az, ox: (a + b) / 2, oy: wantY - (c + e) / 2 };
    };
    const M0 = this.root.matrix.clone();
    this.shots = this.shotList(portrait).map((s) => ({ t: s.t, ...fit(s) }));
    this.root.matrix.copy(M0);
    // resized mid-scene (result panel, rotation): glide from the old view instead of jumping
    this.camFrom = this.camCur && !this.calm && this.ready ? { ...this.camCur } : null;
    this.camBlend = 0;
    this.applyCamera(this.ready ? this.t : 0, 0);
  }
  // shot blend at timeline t: [from, to, k]
  shotAt(t) {
    const S = this.shots, X = [[3.3, 4.0], [6.7, 7.4], [10.6, 11.3], [12.7, TL.lay[1]]];
    if (this.done) return S[4];
    let i = 0, k = 0;
    for (let j = 0; j < X.length; j++) {
      if (t >= X[j][1]) { i = j + 1; continue; }
      if (t > X[j][0]) { i = j; k = easeInOut((t - X[j][0]) / (X[j][1] - X[j][0])); }
      break;
    }
    if (this.calm) k = k < 0.5 ? 0 : 1;
    if (k <= 0 || i >= S.length - 1) return S[Math.min(i, S.length - 1)];
    return mixShot(S[i], S[i + 1], k, this._mix || (this._mix = {}));
  }
  applyCamera(t, dt) {
    if (!this.shots) return;
    let s = this.shotAt(t);
    if (this.camFrom) {
      this.camBlend = Math.min(1, this.camBlend + dt / 0.45);
      s = mixShot(this.camFrom, s, smooth(this.camBlend), this._mix2 || (this._mix2 = {}));
      if (this.camBlend >= 1) this.camFrom = null;
    }
    const cam = this.camera, W = this.W, H = this.H;
    const tgt = this._ctgt || (this._ctgt = new THREE.Vector3());
    tgt.set(s.x, s.y, s.z);
    cam.position.set(tgt.x + Math.sin(s.az) * Math.cos(s.el) * s.d, tgt.y + Math.sin(s.el) * s.d, tgt.z + Math.cos(s.az) * Math.cos(s.el) * s.d);
    cam.lookAt(tgt);
    cam.setViewOffset(W, H, (s.ox * W) / 2, (s.oy * H) / 2, W, H);
    cam.near = Math.max(8, s.d * 0.3); cam.far = s.d * 4;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    this.camDist = s.d;
    this.scene.fog.near = s.d * 1.15; this.scene.fog.far = s.d * 2.4;
    if (this.counterShader) this.counterShader.uniforms.uFocus.value.set(s.x, 0, s.z);
    this.camCur = this.camCur || {};
    Object.assign(this.camCur, s);
  }

  // test hook: deterministic stepping for frame-by-frame video capture (loop only re-renders)
  step(dt) {
    if (!this.ready) return;
    this.manual = true;
    if (!this.done) {
      this.t = Math.min(this.T, this.t + dt);
      while (this.cueI < this.cues.length && this.cues[this.cueI][0] <= this.t) { const [, n, d] = this.cues[this.cueI++]; this.cue(n, d); }
      if (this.t >= this.T) { this.done = true; this.setPhase("done"); this.onDone(); }
    }
    this.time += dt;
    this.update(this.t, dt);
    this.render();
  }

  // ——— frame loop ———
  loop = (now) => {
    if (this.dead) return;
    if (this.manual) { this.last = now; this.raf = requestAnimationFrame(this.loop); return; } // step() renders
    const raw = now - this.last;
    const dt = Math.min(0.05, raw / 1000);
    this.last = now;
    const t0 = performance.now();
    if (!this.phase) this.setPhase("grind"); // caption up at once, while photos/shaders load
    if (this.ready && !this.done) {
      if (this.frozen != null) this.t = this.frozen;
      else this.t = Math.min(this.T, this.t + dt * this.speed);
      while (this.cueI < this.cues.length && this.cues[this.cueI][0] <= this.t) { const [, n, d] = this.cues[this.cueI++]; this.cue(n, d); }
      if (this.t >= this.T && this.frozen == null) { this.done = true; this.setPhase("done"); this.onDone(); }
    }
    this.time += dt;
    this.update(this.ready ? this.t : 0, dt);
    const t1 = performance.now();
    this.render();
    const t2 = performance.now(), ms = t2 - t0;
    const s = this.stats; s.frames++; s.ms += ms; s.worst = Math.max(s.worst, ms);
    s.up = (s.up || 0) + (t1 - t0); s.rd = (s.rd || 0) + (t2 - t1); s.upWorst = Math.max(s.upWorst || 0, t1 - t0);
    if (s.hist.length < 4000) s.hist.push(raw);
    this.raf = requestAnimationFrame(this.loop);
  };

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  // ——— the choreography: everything is a function of t ———
  update(t, dt) {
    const J = this.J, U = this.U, sp = this.spec;
    U.uTime.value = this.time;
    // phases (same names/boundaries as the 2D scene)
    if (this.ready) {
      if (t < 3.4) this.setPhase("grind");
      else if (t < 5.6) this.setPhase("fill");
      else if (t < 6.8) this.setPhase("addons");
      else if (t < TL.lift2[0]) this.setPhase("roll");
      else if (t >= this.T) this.setPhase("done");
      else if (t < TL.lay[1] || !this.hasTops) this.setPhase("twist");
      else this.setPhase("toppings");
    }
    // scene fade-in: light ramps up
    const fade = this.ready ? clamp((performance.now() - this.readyAt) / 450, 0, 1) : 0;
    this.key.intensity = 5.2 * (this.done ? 1 : lerp(0.15, 1, easeOut(Math.max(fade, t > 0.6 ? 1 : 0))));
    // ——— grinder ———
    const gp = this.gpose, G = this.grinder;
    gp.body(t, G.body.matrix); G.body.matrixAutoUpdate = false; G.body.matrixWorldNeedsUpdate = true;
    gp.lid(t, G.lid.matrix); G.lid.matrixAutoUpdate = false; G.lid.matrixWorldNeedsUpdate = true;
    G.group.visible = t < TL.exit[1] + 0.05;
    G.lid.visible = t < TL.open[1];
    // nugs fall into the open chamber, hidden once the lid is shut
    if (this.nugs) {
      const M = G.body.matrix.elements, arr = this.nugs.instanceMatrix.array;
      const q = this._q || (this._q = new THREE.Quaternion()), e = this._e || (this._e = new THREE.Euler());
      for (let i = 0; i < this.nugData.length; i++) {
        const n = this.nugData[i];
        const fallT = 0.32, k = clamp((t - (n.land - fallT)) / fallT, 0, 1);
        const lx = n.dx, lz = n.dz, ly = GR.floorY + n.s * 0.42 + (1 - k * k) * 70;
        const wx = M[0] * lx + M[4] * ly + M[8] * lz + M[12], wy = M[1] * lx + M[5] * ly + M[9] * lz + M[13], wz = M[2] * lx + M[6] * ly + M[10] * lz + M[14];
        e.set(n.rx + (1 - k) * 2, n.ry + (1 - k) * 3, 0); q.setFromEuler(e);
        const s = t < TL.close[1] && t > n.land - fallT ? n.s : 0;
        const te = this._nm || (this._nm = new THREE.Matrix4()), tp = this._np || (this._np = new THREE.Vector3()), ts = this._ns || (this._ns = new THREE.Vector3());
        te.compose(tp.set(wx, wy, wz), q, ts.set(s, s * 0.85, s));
        te.toArray(arr, i * 16);
      }
      this.nugs.instanceMatrix.needsUpdate = true;
    }
    // ——— paper ———
    const pd = seg(t, TL.paper[0], TL.paper[1]);
    const taco = smooth(seg(t, TL.taco[0], TL.taco[1]));
    const pinch = seg(t, TL.pinch[0], TL.pinch[1]);
    const tuck = smooth(seg(t, TL.tuck[0], TL.tuck[1]));
    const rollK = seg(t, TL.roll[0], TL.roll[1]);
    const sealK = seg(t, TL.seal[0], TL.seal[1]);
    // open U while the mix settles (groove visible), closing to a tight U during the pinch-roll
    const phiMax = 1.24 * taco + 0.54 * smooth(seg(t, TL.pinch[0], TL.pinch[0] + 0.45));
    const beta = 0.38 * Math.sin(pinch * Math.PI * 4) * Math.sin(pinch * Math.PI) ;
    let rollP = easeInOut(rollK);
    if (rollK > 0 && rollK < 1) rollP = clamp(rollP + 0.025 * Math.sin(rollK * Math.PI * 6) * Math.sin(rollK * Math.PI), 0, 1);
    // final seal: a tiny extra press-roll back and forth
    const sealWig = sealK > 0.35 && sealK < 1 ? 0.06 * Math.sin((sealK - 0.35) / 0.65 * Math.PI * 2) : 0;
    const zc = J.zAxis - J.D * rollP;
    const alpha = (J.D * rollP) / J.rhoMean + sealWig;
    const ps = {
      dropY: 24 * (1 - easeOut(pd)) * (pd < 1 ? 1 : 0), wob: pd < 1 ? 0.9 * (1 - pd) : 0, time: this.time,
      phiN: phiMax, phiF: phiMax * (1 - smooth(seg(t, TL.tuck[0], TL.tuck[1] - 0.1))),
      beta, tuck, rollP, zc, twist: smooth(seg(t, TL.twist[0], TL.twist[1])), flat: lerp(1, 0.35, taco), seam: smooth(seg(t, TL.seal[0], TL.seal[1])),
    };
    deformPaper(this.paper, J, ps);
    this.paper.mesh.visible = t >= TL.paper[0];
    U.uWet.value = smooth(seg(t, TL.seal[0], TL.seal[0] + 0.3)) * (1 - 0.6 * smooth(seg(t, TL.twist[0], TL.lay[1])));
    U.uPileAO.value = smooth(seg(t, TL.pour[0], TL.pour[1])) * (1 - taco);
    U.uRolled.value = smooth(seg(t, TL.tuck[0], TL.roll[1]));
    // flat sheet on dark wood reads see-through; once rolled the layers stack up
    this.paper.mesh.material.opacity = lerp(1 - J.paper.see * 0.5, J.paper.glass ? 0.3 : lerp(0.97, 0.8, J.paper.see), U.uRolled.value);
    // ——— crutch ———
    if (this.hasCrutch) {
      const cd = seg(t, TL.cdrop[0], TL.cdrop[1]);
      this.crutch.mesh.visible = t >= TL.cdrop[0];
      const coreRot = beta + alpha;
      if (t < TL.taco[0]) updateCrutch(this.crutch, J, { mode: "build", fold: seg(t, TL.fold[0], TL.fold[1]), roll: easeInOut(seg(t, TL.croll[0], TL.croll[1])), drop: 0.45 + 22 * (1 - easeOut(cd)), zAxis: J.zAxis });
      else updateCrutch(this.crutch, J, { mode: "core", cy: J.rho(1) + 0.02, cz: zc, rot: coreRot, lift: 0 });
    }
    if (this.tip) {
      // a solid tip is set down at the filter end, rolls a quarter turn into place, then rides with the core
      const cd = seg(t, TL.cdrop[0], TL.cdrop[1]), cr = easeInOut(seg(t, TL.croll[0], TL.croll[1]));
      this.tip.visible = t >= TL.cdrop[0];
      if (t < TL.taco[0]) {
        const bounce = cd >= 1 ? Math.abs(Math.sin(seg(t, TL.cdrop[1], TL.cdrop[1] + 0.25) * Math.PI)) * 0.8 * (1 - seg(t, TL.cdrop[1], TL.cdrop[1] + 0.25)) : 0;
        const r0 = J.rho(1) + 0.02;
        this.tip.position.set(J.x0, r0 + 0.3 + 22 * (1 - easeOut(cd)) + bounce, J.zAxis + 6 * (1 - cr));
        this.tip.rotation.set(6 * (1 - cr) / r0, 0, 0);
      } else {
        this.tip.position.set(J.x0, J.rho(1) + 0.02, zc);
        this.tip.rotation.set(-(beta + alpha), 0, 0);
      }
    }
    // ——— flower ———
    if (this.flower) {
      const squeeze = smooth(seg(t, TL.taco[0] - 0.05, TL.pinch[0] + 0.45));
      let taps = 0;
      const tp = seg(t, TL.pack[0], TL.pack[1]);
      for (const u of TAPS) taps += smooth((tp - u + 0.04) / 0.08);
      this.flower.update({
        t, grinderM: G.body.matrix.elements, showChamber: t > TL.open[0] + 0.05,
        squeeze, phi: phiMax, beta, alpha, zc, packDu: 1.15 * taps, compress: 0.86, coreLift: 0.0, burnX: this.burnFront != null ? J.x0 + this.burnFront - 0.25 : 1e9,
      });
      this.updateRopes(t, squeeze, 1.15 * taps, beta + alpha, zc);
    }
    this.updateTops(t);
    // ——— lift, pack, twist, lay down (joint root) ———
    this.updateRoot(t);
    this.applyCamera(t, dt);
    // ——— pen ———
    const tp = seg(t, TL.pack[0], TL.pack[1]);
    this.pen.visible = tp > 0 && tp < 1;
    if (this.pen.visible) {
      let u = J.L + 4;
      const inK = easeOut(seg(tp, 0, 0.22)), outK = easeInOut(seg(tp, 0.82, 1));
      u = lerp(J.L + 150, J.L + 6, inK);
      let dip = 0;
      TAPS.forEach((tu, i) => { const d = (tp - tu) / 0.07; if (d > -1 && d < 1) dip = Math.max(dip, (1 - Math.abs(d)) * (1 - Math.abs(d))); });
      const depth = J.uMix1 - 1.15 * (TAPS.filter((x) => tp > x).length + 0.6) ;
      u = lerp(u, depth, dip);
      u = lerp(u, J.L + 160, outK);
      this.pen.position.set(J.x0 + u, J.rho(J.uMix1) + 0.1, J.zAxis - J.D);
    }
    // ——— lighter flame, ember, smoke ———
    this.updateFire(t, dt);
    // key light direction in view space for trichome glints
    {
      const v = U.uKeyDir.value.copy(this.key.position).sub(this.key.target.position).normalize();
      v.transformDirection(this.camera.matrixWorldInverse);
      U.uKeyCol.value.set(1, 0.88, 0.76).multiplyScalar(this.key.intensity);
    }
  }

  updateRoot(t) {
    this.rootK = this.rootAt(t, this.root.matrix);
    this.root.matrixWorldNeedsUpdate = true;
  }
  // joint root transform at timeline t (pure: also used to frame the camera shots)
  rootAt(t, M) {
    const J = this.J;
    const l2 = seg(t, TL.lift2[0], TL.lift2[1]);
    if (l2 <= 0) { M.identity(); return 0; }
    const zc = J.zAxis - J.D;
    const piv = (this._piv || (this._piv = new THREE.Vector3())).set(J.x0 + J.L / 2, J.rho(J.L / 2), zc);
    const C0 = (this._c0 || (this._c0 = new THREE.Vector3())).set(J.x0, J.rho(0), zc);
    const axis = (this._ax || (this._ax = new THREE.Vector3())).set(J.L, J.rho(J.L) - J.rho(0), 0).normalize();
    const kL = easeInOut(l2);
    const tw = seg(t, TL.twist[0], TL.twist[1]);
    const lay = easeInOut(seg(t, TL.lay[0], TL.lay[1]));
    const tp = seg(t, TL.pack[0], TL.pack[1]);
    let pulse = 0;
    for (const u of TAPS) { const d = (tp - u) / 0.06; if (d > -1 && d < 1) pulse = Math.max(pulse, 1 - Math.abs(d)); }
    // seam reveal: roll about the cone axis; a little "twisting" spin while the tip is twisted
    const gamma = -2.25 * kL - 0.32 * Math.sin(tw * Math.PI);
    const pitch = lerp(0.62 * kL, 0, lay), yaw = lerp(-0.12 * kL, this.finYaw, lay);
    const hover = (this._hov || (this._hov = new THREE.Vector3())).set(piv.x + 4, piv.y + 26, piv.z + 8);
    const P = (this._P || (this._P = new THREE.Vector3())).lerpVectors(piv, hover, kL);
    // laid back down where it was rolled, a little closer to the camera
    const fin = (this._fin || (this._fin = new THREE.Vector3())).set(piv.x + 2, piv.y, piv.z + 6);
    P.lerp(fin, lay);
    if (lay > 0.85) P.y += Math.sin((lay - 0.85) / 0.15 * Math.PI) * 0.8;
    // tap jolt along the axis; a small knock when the ash is flicked
    const ax = Math.cos(pitch), ay = Math.sin(pitch);
    P.x -= ax * pulse * 0.7; P.y -= ay * pulse * 0.7;
    let knock = 0;
    if (this.flickT != null && this.flickT < 0.35) knock = Math.sin((this.flickT / 0.35) * Math.PI) * (1 - this.flickT / 0.35);
    const m1 = this._m1 || (this._m1 = new THREE.Matrix4()), m2 = this._m2 || (this._m2 = new THREE.Matrix4()), m3 = this._m3 || (this._m3 = new THREE.Matrix4());
    // M = T(P) * Ry(yaw) * Rz(pitch) * T(-piv) * T(C0) * R(axis, gamma) * T(-C0)
    M.makeTranslation(P.x, P.y + knock * 1.2, P.z);
    m1.makeRotationY(yaw); M.multiply(m1);
    m1.makeRotationZ(pitch + knock * 0.05); M.multiply(m1);
    m1.makeTranslation(-piv.x + C0.x, -piv.y + C0.y, -piv.z + C0.z); M.multiply(m1);
    m2.makeRotationAxis(axis, gamma); M.multiply(m2);
    m3.makeTranslation(-C0.x, -C0.y, -C0.z); M.multiply(m3);
    return kL;
  }

  // rosin snake / live resin: laid along the pile during the add-in pass, then rolled into the core
  updateRopes(t, squeeze, packDu, coreRot, zc) {
    if (!this.ropesIn.length) return;
    const J = this.J, f = this.flower, burnX = this.burnFront != null ? J.x0 + this.burnFront - 0.3 : 1e9;
    const k = smooth((squeeze - 0.15) / 0.6);
    for (const r of this.ropesIn) {
      const grow = seg(t, TL.kief[0] + r.k * 0.12, TL.kief[1] + r.k * 0.05);
      const side = r.k % 2 ? 1 : -1, a0 = r.k % 2 ? 2.3 : 0.9, rr = clamp(J.rhoMean * 0.17, 0.75, 1.25);
      const zOf = (u) => J.zAxis + side * 1.1 + 0.6 * Math.sin(u * 0.23 + r.k * 2);
      if (!r.hy) {
        // where it rests: on the upper crust of the pile, smoothed (a soft rope drapes, it doesn't zigzag)
        const h = new Float32Array(r.N);
        for (let i = 0; i < r.N; i++) {
          const u = lerp(J.uMix0 + 7, J.uMix1 - 6, i / (r.N - 1)), v = [];
          for (let dx = -2; dx <= 2; dx++) for (let dz = -1; dz <= 1; dz++) v.push(f.pileHeight(J.x0 + u + dx, zOf(u) + dz * 0.8));
          v.sort((a, b) => a - b); h[i] = v[Math.floor(v.length * 0.7)];
        }
        for (let pass = 0; pass < 3; pass++) for (let i = 1; i < r.N - 1; i++) h[i] = (h[i - 1] + h[i] * 2 + h[i + 1]) / 4;
        r.hy = h;
      }
      for (let i = 0; i < r.N; i++) {
        const s = i / (r.N - 1), u = lerp(J.uMix0 + 7, J.uMix1 - 6, s);
        const px = J.x0 + u, pz = zOf(u);
        const py = J.paperY + r.hy[i] + rr * 0.3 + 5 * smooth((s - grow + 0.1) / 0.1);
        const u2 = u - packDu * clamp((u - (J.uMix1 - 9)) / 9, 0, 1), rho = J.rho(u2), a = a0 + coreRot, d = rho * 0.3;
        const x = lerp(px, J.x0 + u2, k), y = lerp(py, rho + d * Math.sin(a), k), z = lerp(pz, zc + d * Math.cos(a), k);
        r.place(i, x, y, z);
        r.rad[i] = x > burnX ? 0 : rr * (1 - 0.18 * k);
      }
      r.commit(grow);
    }
  }
  // finishing touches on the finished joint, one after another in the toppings window (as in 2D)
  updateTops(t) {
    const tops = this.tops, A = this.U.uTopA.value;
    if (!tops.length) return;
    const J = this.J, n = tops.length, p = this.done ? 1 : seg(t, TL.top[0], TL.top[1]);
    const ap = (id) => { const i = tops.indexOf(id); return i < 0 ? 0 : clamp(p * n - i, 0, 1); };
    A.set(ap("twax"), ap("glaze"), ap("petals"), ap("uv"));
    const burnX = this.burnFront != null ? J.x0 + this.burnFront - 0.3 : 1e9;
    const zc = J.zAxis - J.D, ur = this.U.uTopR.value;
    if (this.railOut) {
      const r = this.railOut, a = ap("rails"), turns = (ur.y - ur.x) / 30;
      for (let i = 0; i < r.N; i++) {
        const s = i / (r.N - 1), u = lerp(ur.x + 1, ur.y - 1.5, s), th = 0.6 + s * turns * Math.PI * 2;
        const R = J.rho(u) + 0.3 + 0.36, cy = J.rho(u) + 0.1;
        r.place(i, J.x0 + u, cy + R * Math.sin(th), zc + R * Math.cos(th));
        r.rad[i] = J.x0 + u > burnX ? 0 : 0.62;
      }
      r.commit(a);
    }
    if (this.gold) {
      const G = this.gold, a = ap("gold"), m = this._gm || (this._gm = new THREE.Matrix4()), q = this._gq || (this._gq = new THREE.Quaternion()), q2 = this._gq2 || (this._gq2 = new THREE.Quaternion());
      const nv = this._gn || (this._gn = new THREE.Vector3()), z = this._gz || (this._gz = new THREE.Vector3(0, 0, 1)), pv = this._gp || (this._gp = new THREE.Vector3()), sv = this._gs || (this._gs = new THREE.Vector3());
      G.mesh.visible = a > 0;
      if (a > 0) {
        for (let i = 0; i < G.n; i++) {
          const D = G.D, o = i * 5, u = lerp(ur.x + 1, ur.y - 1, D[o]), th = D[o + 1];
          const k = easeOut(clamp((a - D[o + 4] * 0.7) / 0.3, 0, 1)), R = J.rho(u) + 0.24 + (1 - k) * 3, cy = J.rho(u) + 0.1;
          nv.set(0, Math.sin(th), Math.cos(th));
          q.setFromUnitVectors(z, nv); q2.setFromAxisAngle(nv, D[o + 3] + (1 - k) * 4); q.premultiply(q2);
          const sz = J.x0 + u > burnX ? 0 : D[o + 2] * k;
          m.compose(pv.set(J.x0 + u, cy + R * Math.sin(th), zc + R * Math.cos(th)), q, sv.set(sz, sz * 0.8, sz));
          G.mesh.setMatrixAt(i, m);
        }
        G.mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  tipLocal(out, du = 0) {
    const J = this.J, u = this.burnFront != null ? this.burnFront : J.L;
    return out.set(J.x0 + u + du, J.rho(Math.min(u, J.uMix1)), J.zAxis - J.D);
  }
  // screen position (CSS px) of a root-local point; same contract as RollScene.tipPos/hintPos
  screenOf(local) {
    const v = (this._sv || (this._sv = new THREE.Vector3())).copy(local).applyMatrix4(this.root.matrix).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.W, y: ((1 - v.y) / 2) * this.H };
  }
  tipPos() { return this.screenOf(this.tipLocal(this._tp2 || (this._tp2 = new THREE.Vector3()), 0.5)); }
  hintPos() { const J = this.J; return this.screenOf(this.tipLocal(this._tp2 || (this._tp2 = new THREE.Vector3()), 0.6)); }

  updateFire(t, dt) {
    const J = this.J, U = this.U;
    const tip = this._tip || (this._tip = new THREE.Vector3());
    if (this.lightT != null) {
      const p = this.lightT; this.lightT += dt;
      const cross = (x) => p < x && this.lightT >= x;
      if (cross(0.3)) this.cue("flint");
      if (cross(0.36)) this.cue("flame");
      if (cross(0.85)) { this.ignited = true; this.ashK = Math.max(this.ashK, 0.16); this.cue("catch"); }
      if (this.lightT > 1.6) this.lightT = null;
    }
    const inhale = this.puffT != null && this.puffT < 1.1;
    this.puff = inhale ? Math.min(1, this.puff + dt * 3.5) : Math.max(0, this.puff - dt * 1.4);
    // ash length in joint radii, as in the 2D scene: a puff adds ~0.24, idle smoulder a little
    if (this.ignited) this.ashK = Math.min(1.9, this.ashK + dt * (inhale ? 0.22 : 0.012));
    if (this.flickT != null) { this.flickT += dt; if (this.flickT > 0.45) this.flickT = null; }
    if (this.puffT != null) { this.puffT += dt; if (this.puffT > 2.2) this.puffT = null; }
    // burn front: the twist burns off fast, then a slow smoulder (faster while puffing)
    if (this.ignited) {
      const target = J.uTw0 + 0.6;
      if (this.burnFront == null) this.burnFront = J.L;
      if (this.burnFront > target) this.burnFront = Math.max(target, this.burnFront - dt * 14);
      else this.burnFront -= dt * (0.05 + this.puff * 0.9);
      this.burnFront = Math.max(J.uMix0 + 10, this.burnFront);
      U.uBurnU.value = this.burnFront;
    }
    // flame of an (off-screen) lighter licking the tip before it catches
    const fl = this.lightT != null ? clamp((this.lightT - 0.36) / 0.08, 0, 1) * (1 - clamp((this.lightT - 0.95) / 0.2, 0, 1)) : 0;
    const uB = this.burnFront ?? J.L, rB = J.rho(Math.min(uB, J.uMix1));
    this.ashLen = this.ignited ? this.ashK * rB : 0;
    this.tipLocal(tip, this.ashLen + 1.2).applyMatrix4(this.root.matrix);
    this.flame.material.opacity = fl * (0.75 + 0.25 * Math.sin(this.time * 40));
    this.flame.position.copy(tip).add(this._flOff || (this._flOff = new THREE.Vector3(2.5, -3, 4)));
    this.flame.scale.set(7 + Math.sin(this.time * 31) * 0.8, 12 + Math.sin(this.time * 23) * 1.5, 1);
    const heat = this.ignited ? 0.55 + this.puff * 0.45 + 0.08 * Math.sin(this.time * 6.3) : fl * 0.4;
    this.ember.visible = this.ignited || fl > 0.3;
    if (this.ember.visible) {
      // the burning face sits at the end of the ash column (dimmer under a long column)
      const r = rB * 0.96, al = this.ashLen, tail = this.burnFront == null; // tail: the lighter licks the twisted end
      this.ember.position.set(J.x0 + (tail ? J.L - 1.2 : uB + 0.1 + al * 0.985), tail ? rB - 0.5 : rB, J.zAxis - J.D + (tail ? 0.7 : 0));
      const er = tail ? J.rRope * 1.6 : lerp(r, r * 0.42, smooth((al - 0.6) / 1.6));
      this.ember.scale.set(er, er, er);
      this.ember.material.uniforms.uHeat.value = heat * lerp(1, 0.55, clamp(this.ashK / 1.2, 0, 1));
    }
    this.ash.visible = this.ignited && this.ashLen > 0.05;
    if (this.ash.visible) {
      this.ash.position.set(J.x0 + uB - 0.15, rB, J.zAxis - J.D);
      this.ash.scale.set(rB * 0.99, this.ashLen + 0.15, rB * 0.99);
      this.ashU.uLen.value = this.ashLen + 0.15;
    }
    // knocked-off ash: tumbles down, settles on the counter, fades after a few seconds
    if (this.flakes.visible) {
      const F = this.flakeP, Lf = this.flakeL, m = this._fm || (this._fm = new THREE.Matrix4()), q = this._fq || (this._fq = new THREE.Quaternion()), e = this._fe || (this._fe = new THREE.Euler()), sc = this._fs || (this._fs = new THREE.Vector3()), p = this._fp || (this._fp = new THREE.Vector3());
      let alive = 0;
      for (let i = 0; i < this.flakeN; i++) {
        const o = i * 7;
        if (Lf[i] < 0) { m.makeScale(0, 0, 0); this.flakes.setMatrixAt(i, m); continue; }
        Lf[i] += dt; alive++;
        const sz = F[o + 6];
        if (F[o + 1] > sz * 0.5 + 0.05) {
          F[o + 4] -= 1800 * dt;
          F[o] += F[o + 3] * dt; F[o + 1] += F[o + 4] * dt; F[o + 2] += F[o + 5] * dt;
          if (F[o + 1] <= sz * 0.5 + 0.05) { F[o + 1] = sz * 0.5 + 0.05; F[o + 3] *= 0.2; F[o + 5] *= 0.2; F[o + 4] = 0; }
        }
        const fade = 1 - smooth((Lf[i] - 4) / 1.5);
        if (fade <= 0) { Lf[i] = -1; }
        e.set(i * 1.7 + Lf[i] * (F[o + 1] > sz * 0.6 ? 9 : 0), i * 2.3, i * 0.9); q.setFromEuler(e);
        sc.set(sz, sz * 0.55, sz * 0.8).multiplyScalar(Math.max(0, fade));
        m.compose(p.set(F[o], F[o + 1], F[o + 2]), q, sc);
        this.flakes.setMatrixAt(i, m);
      }
      this.flakes.instanceMatrix.needsUpdate = true;
      if (!alive) this.flakes.visible = false;
    }
    this.glow.position.copy(tip);
    this.glow.material.opacity = this.ignited ? 0.32 + this.puff * 0.45 : fl * 0.5;
    this.glow.scale.setScalar(14 + this.puff * 10);
    this.emberLight.position.copy(tip);
    this.emberLight.position.y += 4;
    this.emberLight.intensity = (this.ignited ? 1.4 + this.puff * 2.2 : 0) + fl * 2.5;
    // smoke: thin rising wisp from the tip, thicker during a puff
    const N = this.smokeN, P = this.smokeP, V = this.smokeV, life = this.smokeLife;
    if (this.ignited || fl > 0) {
      this.smokeAcc = (this.smokeAcc || 0) + dt * (this.calm ? 10 : 22) * (1 + this.puff * 2);
      while (this.smokeAcc > 1) {
        this.smokeAcc -= 1;
        let i = this.smokeI = ((this.smokeI || 0) + 1) % N;
        life[i] = 0;
        P[i * 3] = tip.x + (Math.random() - 0.5) * 0.6; P[i * 3 + 1] = tip.y + 1; P[i * 3 + 2] = tip.z;
        V[i * 4] = (Math.random() - 0.5) * 3; V[i * 4 + 1] = 14 + Math.random() * 8; V[i * 4 + 2] = (Math.random() - 0.5) * 3; V[i * 4 + 3] = Math.random() * 6;
      }
    }
    for (let i = 0; i < N; i++) {
      if (life[i] < 0) { this.smokeA[i] = 0; continue; }
      life[i] += dt;
      const L = life[i];
      if (L > 3.2) { life[i] = -1; this.smokeA[i] = 0; continue; }
      const sway = Math.sin(this.time * 1.3 + V[i * 4 + 3] + L * 1.7) * (2 + L * 5);
      P[i * 3] += (V[i * 4] + sway * 0.6) * dt; P[i * 3 + 1] += V[i * 4 + 1] * dt * (1 - L * 0.12); P[i * 3 + 2] += (V[i * 4 + 2] - 2) * dt;
      this.smokeA[i] = 0.16 * clamp(L / 0.25, 0, 1) * (1 - L / 3.2) * (1 + this.puff);
      this.smokeS[i] = 2 + L * 7;
    }
    this.smoke.geometry.attributes.position.needsUpdate = true;
    this.smoke.geometry.attributes.aA.needsUpdate = true;
    this.smoke.geometry.attributes.aS.needsUpdate = true;
    // tap hint ring (constant screen size: sizeAttenuation off → scale is in clip units)
    const hv = this.done && !this.lit;
    this.hint.visible = hv;
    if (hv) {
      const J = this.J;
      this.tipLocal(this.hint.position, 0.6).applyMatrix4(this.root.matrix);
      const px = 30 + 8 * Math.sin(this.time * 4), k = (px / this.H) * 2 / this.camera.projectionMatrix.elements[5];
      this.hint.scale.set(k, k, 1);
      this.hint.material.opacity = 0.45 + 0.4 * Math.sin(this.time * 4);
    }
  }
}

function mixShot(a, b, k, o) {
  for (const key of ["x", "y", "z", "el", "az", "ox", "oy"]) o[key] = a[key] + (b[key] - a[key]) * k;
  o.d = Math.exp(Math.log(a.d) + (Math.log(b.d) - Math.log(a.d)) * k); // dolly evenly in perceived scale
  return o;
}

export { TL as ROLL3D_TIMELINE };
