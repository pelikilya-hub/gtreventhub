// Stone Shop by GTR — should this roll be 3D? Light module: no three.js here, so the app can ask
// before downloading anything. Device gate + per-spec coverage + the localStorage switch:
//   stone.roll3d = "0"    → always the 2D scene
//   stone.roll3d = "1"    → force 3D (skips the device gate and the runtime speed check; hard
//                            failures — no WebGL2, failed import, lost context — still fall back)
//   stone.roll3d = "test" → skip the device gate but keep the runtime speed check
// ?debug in the URL logs every decision to the console.
import { METHODS, SIZES, PAPERS, FILTERS, ADDONS, TOPPINGS } from "../data.js";

export const debug = typeof location !== "undefined" && /[?&]debug\b/.test(location.search);
export const log3d = (...a) => { if (debug) console.info("[roll3d]", ...a); };

let gl2 = null, fast = null;
// plain capability check (the lab page uses it to show its "no WebGL2" note)
export function supportsWebGL2() {
  if (gl2 != null) return gl2;
  gl2 = probe({});
  return gl2;
}
// hardware WebGL2: a context that would fall back to software rendering doesn't count
function fastWebGL2() {
  if (fast != null) return fast;
  fast = probe({ failIfMajorPerformanceCaveat: true }, true);
  return fast;
}
function probe(attrs, hw = false) {
  try {
    const c = document.createElement("canvas");
    const g = c.getContext("webgl2", attrs);
    if (!g) return false;
    let ok = g.getParameter(g.MAX_TEXTURE_SIZE) >= 2048;
    if (hw) {
      const ext = g.getExtension("WEBGL_debug_renderer_info");
      const name = String(g.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : g.RENDERER) || "");
      if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name)) ok = false;
    }
    g.getExtension("WEBGL_lose_context")?.loseContext(); // free the probe context right away
    return ok;
  } catch { return false; }
}

export function pref() {
  try { return localStorage.getItem("stone.roll3d") || ""; } catch { return ""; }
}

// weak phones and data savers keep the light 2D scene
export function lowEnd() {
  const n = typeof navigator !== "undefined" ? navigator : {};
  if (n.connection && n.connection.saveData) return "save-data";
  if (typeof n.deviceMemory === "number" && n.deviceMemory < 4) return "memory " + n.deviceMemory + " GB";
  // iPhone/iPad: Safari занижает hardwareConcurrency (анти-фингерпринт), а GPU у них сильные —
  // по ядрам не отсекаем, медленный телефон всё равно уйдёт в 2D по замеру кадров
  const apple = /iP(hone|ad|od)/.test(n.userAgent || "") || (n.platform === "MacIntel" && n.maxTouchPoints > 1);
  if (!apple && typeof n.hardwareConcurrency === "number" && n.hardwareConcurrency < 4) return "cores " + n.hardwareConcurrency;
  return "";
}

// what the 3D scene can build (everything else stays on the 2D scene): every paper, filter,
// add-in and topping; blunts (leaf wrap) and bong bowls are still 2D only
const has = (list, id) => list.some((x) => x.id === id);
export const SUPPORT = {
  methods: ["cone", "straight", "spliff"],
  filters: FILTERS.map((x) => x.id),
  papers: PAPERS.map((x) => x.id),
  addons: ADDONS.map((x) => x.id),
  toppings: TOPPINGS.map((x) => x.id),
};
export function specIssue(sp) {
  if (!sp || !Array.isArray(sp.strains) || !sp.strains.length) return "no strains";
  if (!SUPPORT.methods.includes(sp.method) || !has(METHODS, sp.method)) return "method " + sp.method;
  if (sp.size && !has(SIZES, sp.size)) return "size " + sp.size;
  if (!SUPPORT.papers.includes(sp.paper)) return "paper " + sp.paper;
  if (!SUPPORT.filters.includes(sp.filter)) return "filter " + sp.filter;
  for (const a of sp.addons || []) if (!SUPPORT.addons.includes(a)) return "add-in " + a;
  for (const t of sp.toppings || []) if (!SUPPORT.toppings.includes(t)) return "topping " + t;
  return "";
}

// device-only part (used for prefetching before the recipe is final)
export function deviceOk() {
  const p = pref();
  if (p === "0") return { ok: false, why: "switched off (stone.roll3d=0)" };
  if (!supportsWebGL2()) return { ok: false, why: "no WebGL2" };
  if (p === "1" || p === "test") return { ok: true, force: p === "1", why: "forced (stone.roll3d=" + p + ")" };
  const low = lowEnd();
  if (low) return { ok: false, why: "low-end device: " + low };
  if (!fastWebGL2()) return { ok: false, why: "software WebGL" };
  return { ok: true, force: false, why: "device ok" };
}

// → { use, force, why }
export function want3D(sp) {
  const d = deviceOk();
  if (!d.ok) return { use: false, force: false, why: d.why };
  const issue = specIssue(sp);
  if (issue) return { use: false, force: d.force, why: "not in 3D yet: " + issue };
  return { use: true, force: d.force, why: d.why };
}
