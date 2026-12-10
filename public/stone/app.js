import { STRAINS, PRODUCTS, CATS, TERPS, EFFECTS, COMMUNITY, FEEL, WEIGHTS, METHODS, SIZES, PAPERS, WRAPS, FILTERS, ADDONS, TOPPINGS, ROLL_FEE } from "./data.js";
import { budThumb, getModel, renderBud, hasThumb } from "./bud.js";
import { productArt } from "./art.js";
import { L, lang, T, tr, $, el, baht, strainById, buzz, fmtG, toast, setLang, extendLang, on, emit, api, markReady, reducedMotion, canvasDpr, idle, readJSON, readStr, store, esc } from "./core.js";
import { RollScene, drawPreview, drawJoint, paperTexture, drawBowl, Smoke } from "./roll.js";
import { lazyArt, cachedRender, whenNear } from "./thumbs.js";


// canvas миниатюры товара (до 360 px — лениво: заглушка, рендер у экрана в простое, thumbs.js)
function artCanvas(item, size) {
  if (item.photo) {
    const i = el("img", { src: item.photo, alt: item.name, loading: "lazy" });
    // фото не пришло (офлайн, 404) — рисованная миниатюра вместо битой картинки
    i.onerror = () => {
      i.onerror = null;
      const card = i.closest(".card");
      if (card) { card.classList.remove("has-ph"); card.querySelector(".ph-live")?.remove(); }
      (i.closest(".ph-frame") || i).replaceWith(drawnArt(item, size));
    };
    return i;
  }
  return drawnArt(item, size);
}
function drawnArt(item, size) {
  if (size <= 360) return lazyArt(item, size);
  const src = item.bud ? budThumb(item, size) : productArt(item, size);
  const c = el("canvas"); c.width = src.width; c.height = src.height;
  c.getContext("2d").drawImage(src, 0, 0);
  return c;
}
const glowOf = (item) => {
  if (item.bud) return item.bud.purple > 0.4 ? "rgba(139,92,255,0.35)" : item.type === "sativa" ? "rgba(198,255,61,0.22)" : "rgba(0,229,255,0.2)";
  return { drinks: "rgba(255,178,46,0.25)", cocktails: "rgba(255,63,164,0.28)", tobacco: "rgba(200,140,60,0.2)", hash: "rgba(200,140,60,0.25)", edibles: "rgba(255,122,26,0.22)", prerolls: "rgba(198,255,61,0.22)", gear: "rgba(0,229,255,0.18)" }[item.cat] || "rgba(139,92,255,0.25)";
};

// ——— корзина ———
// из localStorage берём только целые строки корзины: битая запись не должна ронять меню
const okLine = (c) => c && typeof c === "object" && typeof c.key === "string" && typeof c.name === "string" && Number.isFinite(c.price) && c.price >= 0 && Number.isInteger(c.qty) && c.qty > 0 && (c.kind !== "j" || (c.spec && typeof c.spec === "object"));
let cart = readJSON("stone.cart", [], Array.isArray).filter(okLine).map((c) => (c.kind === "j" ? { ...c, spec: cleanSpec(c.spec) } : c));
const saveCart = () => { store("stone.cart", cart); $("#cartN").textContent = cart.reduce((a, c) => a + c.qty, 0); emit("cart:changed", cart); };
function addToCart(item) {
  const same = cart.find((c) => c.key === item.key);
  if (same) same.qty += 1; else cart.push({ ...item, qty: 1 });
  saveCart();
  buzz(15);
  const b = $("#cartBtn"); b.animate([{ transform: "scale(1)" }, { transform: "scale(1.25)" }, { transform: "scale(1)" }], { duration: 400 });
}

// ——— deck ———
let deckIdx = 0, deckTimer = null, deckOn = true, heroKick = null, teaserKick = null;
function buildDeck() {
  const S = $("#slides");
  // хит недели выбирают в пульте (#staff, overrides.js ставит hit:true); иначе — Wedding Cake
  const star = STRAINS.find((s) => s.hit && s.stock !== false) || STRAINS.find((s) => s.id === "wedding-cake");
  const [nm1, ...nmR] = star.name.split(" ");
  S.innerHTML = `
  <div class="slide s1">
    <div class="bgfx"><div class="glowtext"></div><div class="moon"></div>${palmsSVG()}<div class="sea"></div></div>
    <div class="kicker">${T("s1k")}</div>
    <div class="mega"><span class="g">${T("s1t")[0]}</span><br><span class="o">${T("s1t")[1]}</span></div>
    <div class="lead">${T("s1l")}</div>
    <div class="cta"><button class="btn lime" data-go="menu">🌿 ${T("menu")}</button><button class="btn" data-go="builder">🌀 ${T("roll")}</button></div>
  </div>
  <div class="slide s2">
    <div class="bgfx" style="background:radial-gradient(60% 50% at 70% 40%, rgba(198,255,61,0.12), transparent 70%)"></div>
    <div class="budstage"><div class="ring"></div><canvas class="hero-bud" width="900" height="900"></canvas></div>
    <div class="kicker">${T("s2k")}</div>
    <div class="mega" style="font-size:${star.name.length > 14 ? "clamp(34px,9vw,100px)" : "clamp(44px,12vw,130px)"}"><span class="p">${nm1}</span><br>${nmR.join(" ")}</div>
    <div class="lead">${T("s2l")}</div>
    <div class="stat-row"><div class="stat">${T("thc")}<b>${star.thc}%</b></div><div class="stat">${T("type")}<b>${T(star.type)}</b></div><div class="stat">1g<b>${star.price}฿</b></div></div>
    <div class="cta"><button class="btn pink" data-macro="${star.id}">${T("macro")}</button><button class="btn" data-open="${star.id}">→</button></div>
  </div>
  <div class="slide s3">
    <div class="bgfx" style="background:radial-gradient(70% 50% at 50% 30%, rgba(255,63,164,0.22), transparent 70%)"></div>
    <canvas class="teaser"></canvas>
    <div class="kicker">${T("s3k")}</div>
    <div class="mega" style="font-size:clamp(48px,13vw,150px)">${T("s3t")[0]}<br><span class="g">${T("s3t")[1]}</span></div>
    <div class="lead">${T("s3l")}</div>
    <div class="cta"><button class="btn lime" data-go="builder">🌀 ${T("roll")}</button></div>
  </div>`;
  // герой: под реальный размер на экране, не в первый кадр (слайд 2 скрыт), снимок — в Cache Storage
  const hb = $(".hero-bud", S);
  let heroDone = false;
  heroKick = () => {
    if (heroDone) return;
    heroDone = true;
    const css = hb.getBoundingClientRect().width || Math.min(innerWidth, 620);
    const px = Math.round(Math.min(1240, css * canvasDpr(css, css, { budget: 1.5e6 })) / 20) * 20;
    cachedRender("hero", star, px, (g, n) => renderBud(g, getModel(star), { cx: n / 2, cy: n * 0.4778, S: n * 0.8444, w: n, h: n, lamp: "studio", shadow: true })).then((src) => {
      if (!hb.isConnected) return;
      hb.width = hb.height = px;
      hb.getContext("2d").drawImage(src, 0, 0);
      hb.classList.add("lz-in");
    });
  };
  setTimeout(() => idle(heroKick, 2500), 900);
  $("#dTot").textContent = "03";
  $("#dBars").innerHTML = "<i></i><i></i><i></i>";
  const tick = ["Full Moon", "Haad Rin", "Thai Stick", "Live Rosin", "Buckets", "Sunrise", "Gold Leaf", "Jungle", "Stone Shop", "by GTR"];
  $("#ticker").innerHTML = [...tick, ...tick].map((x) => `${x}<em>✺</em>`).join("");
  goDeck(0);
  startTeaser($(".teaser", S));
}
function goDeck(i) {
  deckIdx = (i + 3) % 3;
  $("#slides").style.transform = `translateX(${-deckIdx * 100}%)`;
  $("#dIdx").textContent = "0" + (deckIdx + 1);
  [...$("#dBars").children].forEach((b, k) => { b.className = k < deckIdx ? "done" : ""; });
  const cur = $("#dBars").children[deckIdx];
  void cur.offsetWidth; cur.className = "on";
  clearTimeout(deckTimer);
  deckTimer = null;
  if (deckIdx === 1 && heroKick) heroKick();
  if (teaserKick) teaserKick();
  // автолистание — только пока дек на экране и без «уменьшить движение»
  if (!reducedMotion && deckOn) deckTimer = setTimeout(() => goDeck(deckIdx + 1), 7000);
}
function palmsSVG() {
  const palm = (x, h, lean, s) => {
    const top = `${x + lean},${100 - h}`;
    let fronds = "";
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI + (i / 8) * Math.PI + (Math.random() - 0.5) * 0.2;
      const len = 13 * s + Math.random() * 4;
      const ex = x + lean + Math.cos(a) * len, ey = 100 - h + Math.sin(a) * len * 0.55 + len * 0.35;
      const cx = x + lean + Math.cos(a) * len * 0.55, cy = 100 - h + Math.sin(a) * len * 0.6 - 2;
      fronds += `<path d="M${top} Q${cx},${cy} ${ex},${ey}" stroke="#05030a" stroke-width="${1.6 * s}" fill="none" stroke-linecap="round"/>`;
    }
    return `<path d="M${x},100 Q${x + lean * 0.3},${100 - h * 0.5} ${top}" stroke="#05030a" stroke-width="${1.4 * s}" fill="none"/>${fronds}`;
  };
  return `<svg class="palms" viewBox="0 0 100 100" preserveAspectRatio="none">${palm(6, 62, 8, 1.1)}${palm(18, 44, -5, 0.8)}${palm(88, 70, -10, 1.2)}${palm(76, 40, 4, 0.7)}<path d="M0,96 Q25,90 50,95 T100,93 V100 H0Z" fill="#05030a"/></svg>`;
}
// витринный джойнт: непрозрачная неотбеленная бумага, картонный «W», золотая пыль — без «пробирки»
const SHOWCASE_SPEC = { method: "cone", size: "ks", paper: "brown", filter: "crutch", strains: [{ id: "gelato-41", g: 0.5 }, { id: "super-lemon-haze", g: 0.5 }], addons: [], toppings: ["gold"] };
function startTeaser(cv) {
  const smoke = new Smoke(120);
  const spec = SHOWCASE_SPEC;
  let last = 0, running = false;
  const loop = (now) => {
    // цикл живёт, только пока виден слайд 3: иначе гасим и ждём teaserKick (goDeck, возврат к деку, вкладка)
    // после смены языка слайды пересобраны: старый холст отцеплен — тоже гасим
    if (!cv.isConnected || deckIdx !== 2 || !deckOn || document.hidden) { running = false; return; }
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016; last = now;
    {
      const r = cv.getBoundingClientRect();
      const dpr = Math.min(2, devicePixelRatio || 1);
      if (cv.width !== Math.round(r.width * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
      const g = cv.getContext("2d");
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, r.width, r.height);
      const k = Math.min(r.width * 0.75 / 125, r.height * 0.3 / 12);
      const t = now / 1000;
      const ang = -0.35 + Math.sin(t * 0.6) * 0.06;
      const G = drawJoint(g, spec, { x: r.width / 2, y: r.height * 0.58, k, angle: ang, appear: 1, time: t, burn: 0.12, ash: 0.7 });
      const tipL = G.len / 2 - G.len * 0.0864 + G.r1 * 0.5;
      // тонкая нить дыма от кончика + редкие мягкие клубы по масштабу джойнта
      const tx = r.width / 2 + Math.cos(ang) * tipL, ty = r.height * 0.58 + Math.sin(ang) * tipL;
      smoke.wisp(tx + (Math.random() - 0.5) * 0.6, ty);
      if (Math.random() < 0.12) smoke.emit(tx, ty, 1, Math.min(0.6, k * 0.22));
      smoke.step(dt); smoke.draw(g);
    }
    if (reducedMotion) { running = false; return; } // «уменьшить движение» — один статичный кадр
    requestAnimationFrame(loop);
  };
  teaserKick = () => { if (!running && cv.isConnected) { running = true; last = 0; requestAnimationFrame(loop); } };
  teaserKick();
}

// ——— меню ———
function buildMenu() {
  const nav = $("#cats");
  nav.innerHTML = CATS.map((c) => `<button class="cat" data-cat="${c.id}">${c.e} ${c[lang]}</button>`).join("");
  const M = $("#menu");
  M.innerHTML = "";
  for (const c of CATS) {
    const sec = el("section", { class: "sec", id: "sec-" + c.id });
    const items = c.id === "flower" ? STRAINS : PRODUCTS.filter((p) => p.cat === c.id);
    sec.innerHTML = `<h2>${c[lang]}<small>${String(items.length).padStart(2, "0")}</small></h2>`;
    if (c.id === "flower") sec.innerHTML += `<p class="sub">${lang === "ru" ? "Цена за грамм. Тапни на шишку — рассмотришь под макро." : "Price per gram. Tap a bud to inspect it under macro."}</p>`;
    const grid = el("div", { class: "grid" });
    for (const it of items) grid.appendChild(card(it));
    sec.appendChild(grid);
    M.appendChild(sec);
    if (c.id === "flower") M.appendChild(banner());
  }
  $("#foot").textContent = T("foot");
  // подсветка активной категории
  const io = new IntersectionObserver((ents) => {
    ents.forEach((e) => {
      if (e.isIntersecting) {
        const id = e.target.id.replace("sec-", "");
        nav.querySelectorAll(".cat").forEach((b) => b.classList.toggle("on", b.dataset.cat === id));
        const on = nav.querySelector(".cat.on");
        on && on.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
      }
    });
  }, { rootMargin: "-40% 0px -55% 0px" });
  M.querySelectorAll(".sec").forEach((s) => io.observe(s));
  emit("menu:rendered", M);
}
function card(it) {
  const b = el("button", { class: "card" + (it.photo ? " has-ph" : ""), "data-id": it.id });
  b.style.setProperty("--glow", glowOf(it));
  const art = el("div", { class: "art" });
  art.appendChild(artCanvas(it, 360));
  if (it.bud) {
    art.insertAdjacentHTML("beforeend", `<span class="badge tag ${it.type}">${T(it.type)}</span><span class="thc">${T("thc")} ${it.thc}%</span>`);
  }
  b.appendChild(art);
  // «450 ฿/г» — валюта перед единицей, как в конструкторе и хитах
  const price = it.bud || it.unit ? `${baht(it.price)}<small>${T("perG")}</small>` : baht(it.price);
  const sub = it.bud ? tr(it.flavor).split(",")[0] : tr(it.desc).split(/[.,](?!\d)/)[0]; // «0.7 г» не рвём по точке
  const cm = it.bud && COMMUNITY[it.id];
  b.insertAdjacentHTML("beforeend", `<div class="meta"><div class="nm">${it.name}</div>${cm ? `<div class="rate">★ ${cm.rating.toFixed(1)} <small>(${cm.reviews >= 1000 ? (cm.reviews / 1000).toFixed(1) + "k" : cm.reviews})</small></div>` : ""}<div class="tag" style="background:none;padding:0;text-transform:none;letter-spacing:0">${sub}</div><div class="row"><span class="pr">${price}</span><span class="add">+</span></div></div>`);
  b.addEventListener("click", (e) => {
    if (e.target.classList.contains("add") && !it.bud && !it.unit) {
      addToCart({ key: it.id, kind: "p", id: it.id, name: it.name, price: it.price });
      toast(`${T("added")}: ${it.name}`);
      return;
    }
    openSheet(it);
  });
  return b;
}
function banner() {
  const d = el("div", { class: "builder-banner" });
  d.innerHTML = `<div class="kicker">${T("bannerK")}</div><h3>${T("bannerT")}</h3><p>${T("bannerP")}</p><button class="btn lime">🌀 ${T("roll")}</button><canvas></canvas>`;
  d.querySelector("button").onclick = () => openBuilder();
  whenNear(d, () => {
    const cv = d.querySelector("canvas");
    if (cv.isConnected) drawPreview(cv, { method: "cone", size: "ks", paper: "gold", filter: "glass", strains: [{ id: "runtz", g: 1 }], addons: [], toppings: ["gold", "uv"] });
  });
  return d;
}

// ——— карточка товара ———
let sheetItem = null;
function openSheet(it) {
  sheetItem = it;
  const S = $("#sheet");
  const isBud = !!it.bud;
  let w = isBud ? 1 : it.unit ? 1 : null;
  const weights = isBud ? WEIGHTS : [0.5, 1, 2, 5];
  S.innerHTML = `<div class="grab"></div><button class="x" id="shX">✕</button>
    <div class="sh-art" style="--glow:${glowOf(it)}"></div>
    <div class="sh-body">
      ${isBud ? `<span class="tag ${it.type}">${T(it.type)} · ${it.sativa}% sativa</span>` : ""}
      <h3>${it.name}</h3>
      ${isBud ? `<div class="orig">${tr(it.origin)}</div>` : ""}
      <p>${tr(it.desc)}</p>
      ${isBud ? budDetails(it) : ""}
      ${w ? `<div class="lbl">${T("weight")}</div><div class="chips" id="wch">${weights.map((x) => `<button class="chip${x === w ? " on" : ""}" data-w="${x}">${x} ${T("grams")}</button>`).join("")}</div>` : ""}
      <div class="sh-actions">
        ${isBud ? `<button class="btn" id="shJ">${T("toJoint")}</button>` : ""}
        <button class="btn lime" id="shAdd">${T("add")} · <span id="shP">${baht(w ? it.price * w : it.price)}</span></button>
      </div>
    </div>`;
  const art = $(".sh-art", S);
  if (isBud && !it.photo) {
    // размер подложки — по месту в шторке; пока крупный рендер готовится, стоит растянутый мастер
    const c = el("canvas", { "aria-hidden": "true" });
    art.appendChild(c);
    const hh = art.clientHeight * 0.92 || 300;
    const px = Math.round(Math.min(900, Math.max(320, hh * canvasDpr(hh, hh, { budget: 1e6 }))) / 20) * 20;
    c.width = c.height = px;
    if (hasThumb(it)) c.getContext("2d").drawImage(budThumb(it, 360), 0, 0, px, px); else c.className = "lz";
    cachedRender("sheet", it, px, (g, n) => renderBud(g, getModel(it), { cx: n / 2, cy: n * 0.4722, S: n * 0.8333, w: n, h: n, lamp: "studio", shadow: true })).then((src) => {
      if (!c.isConnected) return;
      const g = c.getContext("2d");
      g.clearRect(0, 0, px, px); g.drawImage(src, 0, 0);
      c.classList.remove("lz");
    });
  } else art.appendChild(artCanvas(it, 600));
  if (isBud) {
    const mb = el("button", { class: "btn pink macro-btn" }, T("macro"));
    mb.onclick = () => openMacro(it);
    art.appendChild(mb);
  }
  $("#shX").onclick = closeSheet;
  S.querySelectorAll("[data-w]").forEach((b) => (b.onclick = () => {
    w = +b.dataset.w;
    S.querySelectorAll("[data-w]").forEach((x) => x.classList.toggle("on", x === b));
    $("#shP").textContent = baht(it.price * w);
    buzz();
  }));
  $("#shAdd").onclick = (e) => {
    // шторка закрывается анимацией — второй тап по той же кнопке не должен добавить ещё одну
    e.currentTarget.disabled = true;
    addToCart({ key: it.id + (w ? "@" + w : ""), kind: isBud ? "s" : "p", id: it.id, name: it.name + (w ? ` · ${w} ${T("grams")}` : ""), price: w ? it.price * w : it.price });
    toast(`${T("added")}: ${it.name}`);
    closeSheet();
  };
  const j = $("#shJ");
  if (j) j.onclick = () => { closeSheet(); openBuilder({ addStrain: it.id }); };
  $("#ov").classList.add("on");
  S.classList.add("on");
  document.body.classList.add("lock");
  S.scrollTop = 0;
  emit("sheet:open", { item: it, el: S });
}
function budDetails(it) {
  const terps = Object.entries(it.terps).sort((a, b) => b[1] - a[1]);
  return `<div class="kv"><div><small>${T("thc")}</small><b>${it.thc}%</b></div><div><small>${T("cbd")}</small><b>${it.cbd}%</b></div><div><small>1 ${T("grams")}</small><b>${it.price}฿</b></div></div>
    <div class="spec-l"><span>${T("indica")}</span><span>${T("sativa")}</span></div>
    <div class="spectrum"><i style="left:${it.sativa}%"></i></div>
    <div class="lbl">${T("effects")}</div>
    <div class="chips">${it.effects.map((e) => `<span class="chip">${EFFECTS[e].e} ${EFFECTS[e][lang]}</span>`).join("")}</div>
    <div class="lbl">${T("flavor")}</div><div>${tr(it.flavor)}</div>
    ${communityBlock(it)}
    <div class="lbl">${T("terps")}</div>
    <div class="terps">${terps.map(([k, v]) => `<div class="terp"><span>${TERPS[k][lang]}</span><span class="b"><i style="width:${v * 100}%;background:${TERPS[k].color}"></i></span><small>${tr(TERPS[k].note)}</small></div>`).join("")}</div>`;
}
function communityBlock(it) {
  const c = COMMUNITY[it.id];
  if (!c) return "";
  const full = Math.round(c.rating * 2) / 2;
  const stars = [1, 2, 3, 4, 5].map((i) => `<i class="${i <= full ? "on" : i - 0.5 === full ? "half" : ""}">★</i>`).join("");
  const f = (k) => FEEL[k][lang === "ru" ? 0 : 1];
  return `<div class="comm">
    <div class="comm-h"><div><div class="lbl" style="margin:0">${T("community")}</div><div class="stars">${stars}<b>${c.rating.toFixed(1)}</b><small>${c.reviews.toLocaleString("en-US")} ${T("reviews")}</small></div></div>
    <a class="pill" href="${c.url}" target="_blank" rel="noopener">Leafly ↗</a></div>
    <p class="say">«${tr(c.say)}»</p>
    <div class="comm-g"><div><small>${T("feel")}</small><div class="chips">${c.feel.map((k) => `<span class="chip">${f(k)}</span>`).join("")}</div></div>
    <div><small>${T("neg")}</small><div class="chips">${c.neg.map((k) => `<span class="chip neg">${f(k)}</span>`).join("")}</div></div></div>
    <div class="comm-l"><span>🧬 ${tr(c.lineage)}</span><span>👅 ${tr(c.flav)}</span>${c.ref ? `<span>ℹ️ ${T("refNote")} ${c.ref}</span>` : ""}<span>📊 ${T("medTHC")} ${c.thc}% · ${T("ourTHC")} ${it.thc}%</span></div>
  </div>`;
}
function closeSheet() {
  $("#sheet").classList.remove("on");
  $("#ov").classList.remove("on");
  if (!$("#drawer").classList.contains("on")) document.body.classList.remove("lock");
}

// ——— макро ———
// mode: "proc" — процедурная шишка с бесконечным зумом; "photo" — живое фото
// (photoFull) с зумом до разрешения снимка, рисует api.drawPhoto из photos.js.
const M = { it: null, S: 0, cx: 0, cy: 0, lamp: "studio", snap: null, pointers: new Map(), raf: 0, timer: 0, mode: "proc", img: null };
function openMacro(it, opts = {}) {
  M.it = it;
  M.mode = it.photoFull && opts.mode !== "proc" && api.drawPhoto ? "photo" : "proc";
  M.img = null; M.snap = null;
  cancelAnimationFrame(M.anim); clearTimeout(M.introT); clearTimeout(M.timer);
  const box = $("#macro");
  box.classList.add("on");
  box.dataset.mode = M.mode;
  document.body.classList.add("lock");
  const cv = $("#macroCv");
  const dpr = canvasDpr(innerWidth, innerHeight, { budget: 2.6e6 }); // телефон — полный dpr 2, большой экран — в бюджете пикселей
  M.dpr = dpr;
  M.w = innerWidth; M.h = innerHeight;
  cv.width = Math.round(M.w * dpr); cv.height = Math.round(M.h * dpr);
  M.S0 = Math.min(M.w, M.h) * 0.82;
  M.minS = M.S0 * 0.8; M.maxS = M.S0 * 9; // дальше процедурная модель не прибавляет деталей
  M.S = M.S0; M.cx = M.w / 2; M.cy = M.h * 0.48;
  $("#mTitle").textContent = it.name;
  $("#mLamps").innerHTML = ["studio", "uv", "sun"].map((l) => `<button class="chip${l === M.lamp ? " on" : ""}" data-l="${l}">${T("lamps")[l]}</button>`).join("");
  $("#mLamps").querySelectorAll("[data-l]").forEach((b) => (b.onclick = () => { M.lamp = b.dataset.l; $("#mLamps").querySelectorAll(".chip").forEach((x) => x.classList.toggle("on", x === b)); fullRender(); buzz(); }));
  const amb = it.bud?.amber ?? 0, clear = 0.18, cloudy = Math.max(0, 1 - amb - clear);
  $("#mTri").innerHTML = it.bud ? T("tri").map((n, i) => `<span>● ${n} <b>${Math.round([clear, cloudy, amb][i] * 100)}%</b></span>`).join("") : "";
  const h = $("#mHelp"); h.textContent = T("help"); h.style.opacity = 1; setTimeout(() => (h.style.opacity = 0), 3500);
  emit("macro:open", { item: it, mode: M.mode });
  if (M.mode === "photo") {
    const g = cv.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = "#050307"; g.fillRect(0, 0, cv.width, cv.height);
    api.loadPhoto(it.photoFull).then((img) => {
      if (M.it !== it || M.mode !== "photo" || !box.classList.contains("on")) return;
      M.img = img;
      M.ar = img.naturalWidth / img.naturalHeight;
      M.S0 = Math.min(M.h, M.w / M.ar);  // «contain»
      M.minS = M.S0 * 0.9; M.maxS = Math.max(M.S0 * 3, (img.naturalHeight / dpr) * 1.6);  // до ~1.6× исходника, дальше — ∞ 3D
      M.S = M.S0; M.cx = M.w / 2; M.cy = M.h / 2;
      fullRender();
      emit("macro:ready", { item: it, mode: M.mode });
      // наезд на саму шишку (photos.js знает, где она на кадре)
      const tS = Math.min(M.maxS, Math.max(M.S0 * 1.3, Math.max(M.h, M.w / M.ar) * 0.86));
      const tv = api.photoView ? api.photoView(img, { w: M.w, h: M.h, S0: M.S0, maxS: M.maxS }) : { S: tS, cx: M.w / 2, cy: M.h * 0.47 };
      M.introT = setTimeout(() => animateTo(tv, 1400), 250);
    }, () => {
      // 2K-снимок не загрузился (офлайн/обрыв): уже закрытое макро не открываем; открытое — в 3D с подсказкой
      if (M.it !== it || M.mode !== "photo" || !box.classList.contains("on")) return;
      // у шишки есть процедурное 3D, у гаша — нет: тогда просто закрываем
      if (it.bud) { toast(T("phOff")); openMacro(it, { mode: "proc" }); } else { toast(T("phOffX")); closeMacro(); }
    });
    return;
  }
  fullRender();
  emit("macro:ready", { item: it, mode: M.mode });
  // интро-наезд камеры
  const target = { S: M.S0 * 2.6, cx: M.w / 2 + 0.05 * M.S0 * 2.6, cy: M.h * 0.48 + 0.08 * M.S0 * 2.6 };
  M.introT = setTimeout(() => animateTo(target, 1400), 350);
}
// новый размер окна: подложка и масштаб заново, точка в центре экрана остаётся в центре
function refitMacro() {
  const ow = M.w, oh = M.h;
  if (!ow || (ow === innerWidth && oh === innerHeight)) return;
  cancelAnimationFrame(M.anim); clearTimeout(M.introT); clearTimeout(M.timer);
  const z = M.S / M.S0, u = (ow / 2 - M.cx) / M.S, v = (oh / 2 - M.cy) / M.S;
  const cv = $("#macroCv");
  M.dpr = canvasDpr(innerWidth, innerHeight, { budget: 2.6e6 });
  M.w = innerWidth; M.h = innerHeight;
  cv.width = Math.round(M.w * M.dpr); cv.height = Math.round(M.h * M.dpr);
  if (M.mode === "photo" && M.img) {
    M.S0 = Math.min(M.h, M.w / M.ar);
    M.minS = M.S0 * 0.9; M.maxS = Math.max(M.S0 * 3, (M.img.naturalHeight / M.dpr) * 1.6);
  } else {
    M.S0 = Math.min(M.w, M.h) * 0.82;
    M.minS = M.S0 * 0.8; M.maxS = M.S0 * 9; // дальше процедурная модель не прибавляет деталей
  }
  M.S = Math.max(M.minS, Math.min(M.maxS, M.S0 * z));
  M.cx = M.w / 2 - u * M.S; M.cy = M.h / 2 - v * M.S;
  M.snap = null;
  fullRender();
}
function closeMacro() { $("#macro").classList.remove("on"); cancelAnimationFrame(M.anim); clearTimeout(M.introT); clearTimeout(M.timer); if (!$("#sheet").classList.contains("on")) document.body.classList.remove("lock"); emit("macro:close"); }
// фото не уезжает за край экрана
function clampPhoto() {
  const hw = (M.S * M.ar) / 2, hh = M.S / 2;
  M.cx = 2 * hw >= M.w ? Math.min(hw, Math.max(M.w - hw, M.cx)) : Math.min(M.w - hw, Math.max(hw, M.cx));
  M.cy = 2 * hh >= M.h ? Math.min(hh, Math.max(M.h - hh, M.cy)) : Math.min(M.h - hh, Math.max(hh, M.cy));
}
function fullRender() {
  const cv = $("#macroCv"), g = cv.getContext("2d");
  if (M.mode === "photo") {
    if (!M.img) return;
    clampPhoto();
    api.drawPhoto(g, M.img, { cx: M.cx, cy: M.cy, S: M.S, dpr: M.dpr, lamp: M.lamp, hq: true });
    return updHud();
  }
  const off = document.createElement("canvas");
  off.width = cv.width; off.height = cv.height;
  const o = off.getContext("2d");
  const d = M.dpr;
  o.fillStyle = M.lamp === "uv" ? "#0a0418" : "#050307";
  o.fillRect(0, 0, off.width, off.height);
  bokeh(o, off.width, off.height);
  renderBud(o, getModel(M.it), { cx: M.cx * d, cy: M.cy * d, S: M.S * d, w: off.width, h: off.height, lamp: M.lamp });
  M.snap = { c: off, S: M.S, cx: M.cx, cy: M.cy };
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.drawImage(off, 0, 0);
  updHud();
}
function bokeh(o, w, h) {
  const cols = M.lamp === "uv" ? ["rgba(139,92,255,", "rgba(0,229,255,"] : M.lamp === "sun" ? ["rgba(255,180,80,", "rgba(255,230,160,"] : ["rgba(198,255,61,", "rgba(255,247,214,"];
  for (let i = 0; i < 9; i++) {
    const x = ((i * 397) % 100) / 100 * w, y = ((i * 211) % 100) / 100 * h, r = (0.05 + ((i * 53) % 10) / 70) * Math.max(w, h);
    const gr = o.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, cols[i % 2] + "0.06)"); gr.addColorStop(1, cols[i % 2] + "0)");
    o.fillStyle = gr; o.fillRect(0, 0, w, h);
  }
}
function quickDraw() {
  const cv = $("#macroCv"), g = cv.getContext("2d"), s = M.snap;
  if (M.mode === "photo") {
    // фото дешёвое: во время жеста рисуем прямо из исходника, без блума
    if (!M.img) return;
    clampPhoto();
    api.drawPhoto(g, M.img, { cx: M.cx, cy: M.cy, S: M.S, dpr: M.dpr, lamp: M.lamp, hq: false });
    updHud();
    clearTimeout(M.timer);
    M.timer = setTimeout(fullRender, 160);
    return;
  }
  if (!s) return;
  const k = M.S / s.S;
  const d = M.dpr;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = "#050307"; g.fillRect(0, 0, cv.width, cv.height);
  g.setTransform(k, 0, 0, k, (M.cx - s.cx * k) * d, (M.cy - s.cy * k) * d);
  g.drawImage(s.c, 0, 0);
  updHud();
  clearTimeout(M.timer);
  M.timer = setTimeout(fullRender, 140);
}
function updHud() {
  const z = M.S / M.S0;
  const ph = M.mode === "photo";
  $("#mZoom").textContent = `×${z.toFixed(1)} · ${ph ? T("phHud") || "photo" : z > 6 ? "trichome view" : z > 2.5 ? "100mm macro" : "50mm"}`;
  $("#mRange").value = Math.log(M.S / M.minS) / Math.log(M.maxS / M.minS);
  emit("macro:zoom", { z, mode: M.mode, atMax: M.S >= M.maxS * 0.97 });
}
function zoomAt(px, py, f) {
  const nS = Math.max(M.minS, Math.min(M.maxS, M.S * f));
  const k = nS / M.S;
  M.cx = px - (px - M.cx) * k; M.cy = py - (py - M.cy) * k; M.S = nS;
  quickDraw();
}
function animateTo(t, dur = 600) {
  cancelAnimationFrame(M.anim);
  if (reducedMotion) dur = 1; // без наездов камеры — сразу в точку
  const s0 = { S: M.S, cx: M.cx, cy: M.cy }, t0 = performance.now();
  const step = (now) => {
    const u = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - u, 3);
    M.S = s0.S + (t.S - s0.S) * e; M.cx = s0.cx + (t.cx - s0.cx) * e; M.cy = s0.cy + (t.cy - s0.cy) * e;
    quickDraw();
    if (u < 1) M.anim = requestAnimationFrame(step);
  };
  M.anim = requestAnimationFrame(step);
}
function bindMacro() {
  const cv = $("#macroCv");
  $("#mClose").onclick = closeMacro;
  cv.addEventListener("wheel", (e) => { e.preventDefault(); cancelAnimationFrame(M.anim); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
  let lastTap = 0, pinch = null;
  cv.addEventListener("pointerdown", (e) => {
    cv.setPointerCapture(e.pointerId);
    cancelAnimationFrame(M.anim);
    M.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (M.pointers.size === 2) { const [a, b] = [...M.pointers.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) }; }
    const now = performance.now();
    if (now - lastTap < 280 && M.pointers.size === 1) {
      const f = M.mode === "photo" ? (M.S / M.S0 > 2.2 ? M.S0 / M.S : Math.min(2.5, M.maxS / M.S)) : M.S / M.S0 > 6 ? M.S0 / M.S : 4;
      const nS = M.S * f, k = f;
      animateTo({ S: nS, cx: e.clientX - (e.clientX - M.cx) * k, cy: e.clientY - (e.clientY - M.cy) * k }, 500);
    }
    lastTap = now;
  });
  cv.addEventListener("pointermove", (e) => {
    const p = M.pointers.get(e.pointerId);
    if (!p) return;
    if (M.pointers.size === 1) { M.cx += e.clientX - p.x; M.cy += e.clientY - p.y; quickDraw(); }
    p.x = e.clientX; p.y = e.clientY;
    if (M.pointers.size === 2 && pinch) {
      const [a, b] = [...M.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / pinch.d);
      pinch.d = d;
    }
  });
  const up = (e) => { M.pointers.delete(e.pointerId); if (M.pointers.size < 2) pinch = null; };
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
  $("#mRange").addEventListener("input", (e) => {
    const nS = M.minS * Math.pow(M.maxS / M.minS, +e.target.value);
    zoomAt(M.w / 2, M.h / 2, nS / M.S);
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape") { if ($("#macro").classList.contains("on")) closeMacro(); else if ($("#stage").classList.contains("on")) closeStage(); else closeSheet(); } });
}

// ——— конструктор ———
function defaultSpec() { return { strains: [], method: "cone", size: "ks", sizeAuto: true, paper: "hemp", filter: "crutch", addons: [], toppings: [], tobacco: 30 }; }
// сохранённый/чужой рецепт → валидный: недостающие поля по умолчанию, неизвестные сорта
// (сняты с меню) и опции выбрасываем — иначе blend()/recap/скрутка падают на undefined
function cleanSpec(o) {
  const d = defaultSpec();
  if (!o || typeof o !== "object") return d;
  const has = (arr, id) => arr.some((x) => x.id === id);
  const s = { ...d };
  s.method = has(METHODS, o.method) ? o.method : d.method;
  s.size = has(SIZES, o.size) ? o.size : d.size;
  s.sizeAuto = typeof o.sizeAuto === "boolean" ? o.sizeAuto : d.sizeAuto;
  s.paper = has(s.method === "blunt" ? WRAPS : PAPERS, o.paper) ? o.paper : s.method === "blunt" ? WRAPS[0].id : d.paper;
  s.filter = has(FILTERS, o.filter) ? o.filter : d.filter;
  const t = Math.round(+o.tobacco);
  s.tobacco = Number.isFinite(t) ? Math.min(70, Math.max(10, t)) : d.tobacco;
  const seen = new Set();
  s.strains = (Array.isArray(o.strains) ? o.strains : [])
    .filter((x) => x && strainById(x.id) && !seen.has(x.id) && seen.add(x.id))
    .slice(0, 4)
    .map((x) => ({ id: x.id, g: Math.min(2, Math.max(0.1, Math.round((+x.g || 0.5) * 10) / 10)) }));
  s.addons = [...new Set(Array.isArray(o.addons) ? o.addons : [])].filter((id) => has(ADDONS, id));
  s.toppings = [...new Set(Array.isArray(o.toppings) ? o.toppings : [])].filter((id) => has(TOPPINGS, id));
  return s;
}
let spec = cleanSpec(readJSON("stone.spec", null));
let step = 0;
const isBong = () => spec.method === "bong";
const skipStep = (i) => isBong() && (i === 2 || i === 3 || i === 5);

function openBuilder(opts = {}) {
  if (opts.addStrain) {
    if (!spec.strains.find((s) => s.id === opts.addStrain)) {
      if (spec.strains.length >= 4) spec.strains.shift();
      spec.strains.push({ id: opts.addStrain, g: 0.5 });
    }
    step = 0;
  }
  if (opts.preset) { spec = cleanSpec(opts.preset); step = opts.step ?? 6; }
  $("#builder").classList.add("on");
  document.body.classList.add("lock");
  renderBuilder();
  emit("builder:open", spec);
}
function closeBuilder() { $("#builder").classList.remove("on"); document.body.classList.remove("lock"); }

function weedG() { return spec.strains.reduce((a, s) => a + (strainById(s.id) ? s.g : 0), 0); }
function extraG() { return spec.addons.reduce((a, id) => a + (ADDONS.find((x) => x.id === id)?.g || 0), 0); }
function tobaccoG() { return spec.method === "spliff" ? (weedG() * spec.tobacco) / (100 - spec.tobacco) : 0; }
function fillG() { return weedG() + extraG() + tobaccoG(); }
// переполнение: сообщение и куда вести (0 — сорта/граммы, 1 — способ/размер); null — всё влезает
const BOWL_CAP = 1; // г в чаше бонга
function capIssue() {
  const f = fillG(), up = (x) => fmtG(Math.ceil(x * 10 - 1e-6) / 10);
  if (isBong()) return f > BOWL_CAP + 0.05 ? { msg: T("overBowl").replace("{cap}", BOWL_CAP).replace("{x}", up(f - BOWL_CAP)), step: 0 } : null;
  const sz = SIZES.find((x) => x.id === spec.size), max = SIZES[SIZES.length - 1];
  if (!sz || f <= sz.cap + 0.05) return null;
  // больше самого большого размера — просим убрать граммы, а не «взять размер больше»
  if (f > max.cap + 0.05) return { msg: T("overMax").replace("{size}", max.name).replace("{cap}", max.cap).replace("{x}", up(f - max.cap)), step: 0 };
  return { msg: T("over").replace("{size}", sz.name), step: 1 };
}
function autoSize() {
  if (!spec.sizeAuto || isBong()) return;
  const f = fillG();
  const s = SIZES.find((x) => x.cap >= f) || SIZES[SIZES.length - 1];
  spec.size = s.id;
}
function price() {
  let p = ROLL_FEE;
  for (const s of spec.strains) p += (strainById(s.id)?.price || 0) * s.g;
  const m = METHODS.find((x) => x.id === spec.method); p += m.price;
  if (!isBong()) {
    p += SIZES.find((x) => x.id === spec.size).price;
    const pp = spec.method === "blunt" ? WRAPS.find((w) => w.id === spec.paper) : PAPERS.find((x) => x.id === spec.paper);
    p += pp?.price || 0;
    p += FILTERS.find((x) => x.id === spec.filter)?.price || 0;
    for (const id of spec.toppings) p += TOPPINGS.find((x) => x.id === id).price;
  }
  for (const id of spec.addons) p += ADDONS.find((x) => x.id === id).price;
  return p;
}
function thcMg() {
  let mg = 0;
  for (const s of spec.strains) mg += s.g * (strainById(s.id)?.thc || 0) * 10;
  for (const id of spec.addons) { const a = ADDONS.find((x) => x.id === id); mg += a.g * a.thc * 10; }
  if (!isBong()) for (const id of spec.toppings) mg += (TOPPINGS.find((x) => x.id === id).thc || 0) * 10;
  return mg;
}
function level() { const mg = thcMg(); return mg < 90 ? 0 : mg < 170 ? 1 : mg < 280 ? 2 : mg < 420 ? 3 : 4; }
function blend() {
  const total = weedG() || 1;
  const terp = {}, fx = {};
  let sat = 0;
  for (const s of spec.strains) {
    const st = strainById(s.id); if (!st) continue;
    const w = s.g / total;
    sat += st.sativa * w;
    for (const [k, v] of Object.entries(st.terps)) terp[k] = (terp[k] || 0) + v * w;
    st.effects.forEach((e, i) => (fx[e] = (fx[e] || 0) + w * (4 - i)));
  }
  if (spec.addons.includes("lavender")) fx.sleepy = (fx.sleepy || 0) + 0.8;
  if (spec.addons.includes("damiana")) fx.aroused = (fx.aroused || 0) + 0.8;
  if (spec.addons.includes("mint")) fx.focused = (fx.focused || 0) + 0.4;
  return { sat, terp: Object.entries(terp).sort((a, b) => b[1] - a[1]).slice(0, 4), fx: Object.entries(fx).sort((a, b) => b[1] - a[1]).slice(0, 4).map((x) => x[0]) };
}
function jointName() {
  const b = blend();
  const top = b.fx[0] || "happy";
  const adj = { energetic: "Rocket", sleepy: "Hammock", happy: "Sunny", euphoric: "Cosmic", relaxed: "Lazy", creative: "Psychedelic", giggly: "Giggle", hungry: "Munchie", social: "Party", focused: "Laser", aroused: "Tantric" }[top];
  const noun = { cone: "Cone", straight: "Stick", spliff: "Spliff", blunt: "Blunt", bong: "Bowl" }[spec.method];
  const places = ["Full Moon", "Haad Rin", "Jungle", "Sunrise", "Zen Beach", "Bottle Beach", "Thong Sala", "Srithanu", "Half Moon", "Coconut"];
  const h = [...JSON.stringify(spec.strains) + spec.paper + spec.addons.join()].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  return `${places[h % places.length]} ${adj} ${noun}`;
}

function renderBuilder() {
  if (skipStep(step)) step = Math.min(6, step + 1);
  autoSize();
  store("stone.spec", spec);
  const steps = T("steps");
  $("#bSteps").innerHTML = steps.map((n, i) => `<button class="stp${i === step ? " on" : ""}${i < step && !skipStep(i) ? " ok" : ""}${skipStep(i) ? " skip" : ""}" data-s="${i}"><i>0${i + 1}</i>${n}</button>`).join("");
  $("#bSteps").querySelectorAll("[data-s]").forEach((b) => (b.onclick = () => { const s = +b.dataset.s; if (skipStep(s)) return; if (s > 0 && !spec.strains.length) return toast(T("needStrain")); step = s; renderBuilder(); }));
  $("#bSteps").querySelector(".on")?.scrollIntoView({ inline: "center", block: "nearest" });
  const B = $("#bBody");
  B.innerHTML = "";
  [stepStrains, stepMethod, stepPaper, stepFilter, stepAddons, stepToppings, stepRecap][step](B);
  updateSummary();
  $("#bNext").textContent = step === 6 ? T("rollIt") : T("next");
  $("#bBack").style.visibility = step === 0 ? "hidden" : "visible";
  B.parentElement.scrollTop = 0;
}
function updateSummary() {
  autoSize();
  store("stone.spec", spec);
  requestAnimationFrame(() => drawPreview($("#bPrev"), spec));
  $("#bPrice").textContent = baht(price());
  const sz = SIZES.find((x) => x.id === spec.size);
  $("#bGrams").textContent = spec.strains.length ? `${fmtG(fillG())} ${T("grams")} · ${isBong() ? "bong" : sz.name}` : T("needStrain");
  const lv = level();
  $("#bMeter").innerHTML = spec.strains.length ? `<span>${["🌍", "🌙", "🔴", "🪐", "🌌"][lv]} ${T("lvl")[lv]}</span><span>THC ≈ ${Math.round(thcMg())} mg</span>` : "";
  const cap = spec.strains.length ? capIssue() : null;
  $("#bWarn").textContent = cap ? cap.msg : "";
  $("#bNext").classList.toggle("blocked", !!cap && step === 6);
}
const head = (B, t, h) => B.insertAdjacentHTML("beforeend", `<h4>${T(t)}</h4><p class="hint">${T(h)}</p>`);

function stepStrains(B) {
  head(B, "st0", "st0h");
  for (const st of STRAINS) {
    const sel = spec.strains.find((s) => s.id === st.id);
    const r = el("div", { class: "srow" + (sel ? " on" : "") });
    r.appendChild(artCanvas(st, 140));
    r.insertAdjacentHTML("beforeend", `<div><div class="nm">${st.name}</div><div class="sm">${T(st.type)} · ${st.thc}% · ${st.price}฿${T("perG")}</div></div><button class="tg">${sel ? "✓" : "+"}</button>`);
    if (sel) {
      const gr = el("div", { class: "gram" });
      gr.innerHTML = `<span>0.1</span><input type="range" min="0.1" max="2" step="0.1" value="${sel.g}"><b>${fmtG(sel.g)} ${T("grams")}</b>`;
      const inp = gr.querySelector("input");
      inp.oninput = () => { sel.g = +inp.value; gr.querySelector("b").textContent = `${fmtG(sel.g)} ${T("grams")}`; updateSummary(); };
      r.appendChild(gr);
    }
    r.querySelector(".tg").onclick = () => {
      if (sel) spec.strains = spec.strains.filter((s) => s !== sel);
      else { if (spec.strains.length >= 4) return toast(lang === "ru" ? "Максимум 4 сорта" : "Max 4 strains"); spec.strains.push({ id: st.id, g: 0.5 }); }
      buzz(); renderBuilder();
    };
    B.appendChild(r);
  }
}
function optGrid(B, list, isOn, onPick, extra) {
  const grid = el("div", { class: "opts" });
  // колонок на десктопе: все в ряд (до 7), иначе — два ровных ряда без «висящей» карточки
  grid.style.setProperty("--c", list.length <= 7 ? list.length : Math.ceil(list.length / 2));
  for (const o of list) {
    const b = el("button", { class: "opt" + (isOn(o) ? " on" : "") });
    if (extra) extra(b, o);
    b.insertAdjacentHTML("beforeend", `<div class="nm">${o[lang] || o.name}</div>${o.d ? `<div class="ds">${tr(o.d)}</div>` : ""}<div class="pr">${o.price ? "+" + baht(o.price) : lang === "ru" ? "включено" : "included"}</div>`);
    b.onclick = () => { onPick(o); buzz(); renderBuilder(); };
    grid.appendChild(b);
  }
  B.appendChild(grid);
}
function stepMethod(B) {
  head(B, "st1", "st1h");
  optGrid(B, METHODS, (o) => o.id === spec.method, (o) => {
    const wasBlunt = spec.method === "blunt";
    spec.method = o.id;
    if (o.id === "blunt") spec.paper = WRAPS[0].id; else if (wasBlunt) spec.paper = "hemp";
  }, (b, o) => {
    const c = el("canvas", { class: "mini" });
    b.appendChild(c);
    c._spec = { ...spec, method: o.id, paper: o.id === "blunt" ? "leaf" : spec.method === "blunt" ? "hemp" : spec.paper, toppings: [], size: "ks" };
    requestAnimationFrame(() => drawPreview(c, c._spec));
  });
  if (!isBong()) {
    B.insertAdjacentHTML("beforeend", `<div class="lbl">${T("size")}</div>`);
    const ch = el("div", { class: "chips" });
    for (const s of SIZES) {
      const b = el("button", { class: "chip" + (s.id === spec.size ? " on" : "") }, `${s.name} <small style="opacity:.6">≤${s.cap}${T("grams")}</small>`);
      b.onclick = () => { spec.size = s.id; spec.sizeAuto = false; buzz(); renderBuilder(); };
      ch.appendChild(b);
    }
    B.appendChild(ch);
  }
  if (spec.method === "spliff") {
    B.insertAdjacentHTML("beforeend", `<div class="lbl">${T("tobacco")}: <b id="tbv">${spec.tobacco}%</b></div>`);
    const inp = el("input", { type: "range", min: "10", max: "70", step: "5", value: spec.tobacco, style: "width:100%" });
    inp.oninput = () => { spec.tobacco = +inp.value; $("#tbv").textContent = spec.tobacco + "%"; updateSummary(); };
    B.appendChild(inp);
  }
}
function stepPaper(B) {
  head(B, "st2", "st2h");
  const list = spec.method === "blunt" ? WRAPS : PAPERS;
  optGrid(B, list, (o) => o.id === spec.paper, (o) => (spec.paper = o.id), (b, o) => {
    const sw = el("div", { class: "sw" });
    sw.style.backgroundImage = `url(${paperTexture(o).toDataURL()})`;
    if (o.metal) sw.style.boxShadow = "inset 0 0 20px rgba(255,240,180,0.6)";
    b.appendChild(sw);
  });
}
function stepFilter(B) {
  head(B, "st3", "st3h");
  const ic = { crutch: "〰️", spiral: "🌀", glass: "🔮", wood: "🪵", carbon: "⚫", none: "🚫" };
  optGrid(B, FILTERS, (o) => o.id === spec.filter, (o) => (spec.filter = o.id), (b, o) => b.insertAdjacentHTML("beforeend", `<div class="ic">${ic[o.id]}</div>`));
}
function stepAddons(B) {
  head(B, "st4", "st4h");
  optGrid(B, ADDONS, (o) => spec.addons.includes(o.id), (o) => { spec.addons = spec.addons.includes(o.id) ? spec.addons.filter((x) => x !== o.id) : [...spec.addons, o.id]; },
    (b, o) => b.insertAdjacentHTML("beforeend", `<div class="sw" style="height:22px;background:${o.rail ? `linear-gradient(90deg,transparent 10%,${o.rail} 10% 90%,transparent 90%)` : `radial-gradient(circle,${o.dot.c} 30%,transparent 32%) 0 0/9px 9px`}"></div>`));
}
function stepToppings(B) {
  head(B, "st5", "st5h");
  const ic = { twax: "✨", rails: "🍯", gold: "🪙", glaze: "💧", petals: "🌹", uv: "🌈" };
  optGrid(B, TOPPINGS, (o) => spec.toppings.includes(o.id), (o) => { spec.toppings = spec.toppings.includes(o.id) ? spec.toppings.filter((x) => x !== o.id) : [...spec.toppings, o.id]; },
    (b, o) => b.insertAdjacentHTML("beforeend", `<div class="ic">${ic[o.id]}</div>`));
}
function recapRows() {
  const nm = (arr, id) => { const o = arr.find((x) => x.id === id); return o ? o[lang] || o.name : "—"; };
  const rows = [
    [T("steps")[0], spec.strains.filter((s) => strainById(s.id)).map((s) => `${strainById(s.id).name} ${fmtG(s.g)}${T("grams")}`).join(" + ") || "—"],
    [T("steps")[1], nm(METHODS, spec.method) + (isBong() ? "" : " · " + SIZES.find((x) => x.id === spec.size).name) + (spec.method === "spliff" ? ` · ${spec.tobacco}% tob.` : "")],
  ];
  if (!isBong()) {
    rows.push([T("steps")[2], nm(spec.method === "blunt" ? WRAPS : PAPERS, spec.paper)]);
    rows.push([T("steps")[3], nm(FILTERS, spec.filter)]);
  }
  rows.push([T("steps")[4], spec.addons.map((id) => nm(ADDONS, id)).join(", ") || "—"]);
  if (!isBong()) rows.push([T("steps")[5], spec.toppings.map((id) => nm(TOPPINGS, id)).join(", ") || "—"]);
  return rows;
}
function stepRecap(B) {
  head(B, "st6", "st6h");
  const b = blend();
  B.insertAdjacentHTML("beforeend", `<div class="recap">${recapRows().map(([a, c]) => `<div><span>${a}</span><span>${c}</span></div>`).join("")}</div>
   <div class="lbl">${T("blend")}</div>
   <div class="spec-l"><span>${T("indica")}</span><span>${T("sativa")}</span></div><div class="spectrum"><i style="left:${b.sat}%"></i></div>
   <div class="chips">${b.fx.map((e) => `<span class="chip">${EFFECTS[e].e} ${EFFECTS[e][lang]}</span>`).join("")}</div>
   <div class="terps" style="margin-top:14px">${b.terp.map(([k, v]) => `<div class="terp"><span>${TERPS[k][lang]}</span><span class="b"><i style="width:${v * 100}%;background:${TERPS[k].color}"></i></span></div>`).join("")}</div>`);
}
function bindBuilder() {
  $("#bClose").onclick = closeBuilder;
  $("#bReset").onclick = () => { spec = defaultSpec(); step = 0; renderBuilder(); };
  $("#bBack").onclick = () => { do step--; while (step > 0 && skipStep(step)); renderBuilder(); };
  $("#bNext").onclick = () => {
    if (!spec.strains.length) return toast(T("needStrain"));
    if (step === 6) return startRoll();
    do step++; while (step < 6 && skipStep(step));
    renderBuilder();
  };
}

// ——— сцена скрутки ———
let scene = null;
// подписи фаз: у бонга своя история (чаша, а не бумага); после поджига — подсказка про затяжку
function capHTML(p, sp) {
  const b = sp.method === "bong";
  return `${(b && T("phB")[p]) || T("ph")[p]}<small>${(b && T("phsB")[p]) || T("phs")[p]}</small>`;
}
function litCap(sp) { $("#sCap").innerHTML = `${T("phLit")}<small>${T(sp.method === "bong" ? "phsLitB" : "phsLit")}</small>`; }
function startRoll() {
  // невозможный рецепт (8 г в Cannon, 3 г в чашу) не крутим и не продаём — ведём туда, где поправить
  const cap = capIssue();
  if (cap) {
    toast(cap.msg); buzz(30);
    if (!$("#builder").classList.contains("on")) openBuilder();
    step = cap.step; renderBuilder();
    return;
  }
  const st = $("#stage");
  st.classList.add("on");
  $("#sRes").classList.remove("on");
  $("#sSkip").style.display = "";
  const snapshot = JSON.parse(JSON.stringify(spec));
  requestAnimationFrame(() => {
    scene && scene.destroy();
    scene = new RollScene($("#sCv"), snapshot, {
      onPhase: (p) => { $("#sCap").innerHTML = capHTML(p, snapshot); buzz(p === "done" ? 40 : 10); emit("roll:phase", { phase: p, spec: snapshot, scene }); },
      onDone: () => { showResult(snapshot); emit("roll:done", { spec: snapshot, scene, el: $("#sRes") }); },
      // сцена — под полосой подписи (по её min-height, чтобы не прыгать от длины текста)
      inset: () => { const c = $("#sCap"); return c.offsetTop + (parseFloat(getComputedStyle(c).minHeight) || 0); },
    });
  });
}
function closeStage() { scene && scene.destroy(); scene = null; $("#stage").classList.remove("on"); }
function showResult(sp) {
  const R = $("#sRes");
  const lv = level(), b = blend(), name = jointName(), p = price();
  $("#sSkip").style.display = "none"; // прячем только когда есть чем заменить
  R.innerHTML = `<div class="name"><small>STONE SHOP · ${fmtG(fillG())} ${T("grams")} · THC ≈ ${Math.round(thcMg())} mg</small>${name}</div>
   <div class="level"><div class="pl">${["🌍", "🌙", "🔴", "🪐", "🌌"].map((e, i) => `<i class="${i <= lv ? "on" : ""}">${e}</i>`).join("")}</div><b>${T("strength")}: ${T("lvl")[lv]}</b></div>
   <div class="fx-row">${b.fx.map((e) => `<span class="chip">${EFFECTS[e].e} ${EFFECTS[e][lang]}</span>`).join("")}</div>
   <div class="r-actions">
     <button class="btn pink" id="rLight">${T("light")}</button>
     <button class="btn lime" id="rCart">${T("add")} · ${baht(p)}</button>
   </div>
   <div class="r-tools">
     <button class="btn" id="rEdit">${ico(T("edit"))}</button>
     <button class="btn" id="rAgain">${ico(T("again"))}</button>
     <button class="btn" id="rShare">${ico("📋 " + T("share"))}</button>
   </div>`;
  R.classList.add("on");
  requestAnimationFrame(() => scene && scene.resize());
  $("#rLight").onclick = () => {
    if (!scene) return;
    if (!scene.lit) { scene.light(); $("#rLight").textContent = T("puff"); litCap(sp); buzz(30); }
    else { scene.doPuff(); buzz(60); }
  };
  $("#sCv").onclick = () => $("#rLight")?.click();
  let addedAt = 0;
  $("#rCart").onclick = () => {
    // двойной тап — одна позиция; тот же рецепт ещё раз — +1 к количеству, а не новая строка
    if (performance.now() - addedAt < 700) return;
    addedAt = performance.now();
    const cap = capIssue();
    if (cap) return toast(cap.msg);
    const noun = T("jointNms")[sp.method] || T("jointNm");
    addToCart({ key: "j:" + recipeKey(sp), kind: "j", name: `${noun} «${name}»`, price: p, spec: sp, sub: recapRows().map((r) => r[1]).filter((v) => v && v !== "—").join(" · ") });  // пустые «—» в корзине не нужны
    toast(T("cartAddJ").replace("{n}", noun));
  };
  $("#rEdit").onclick = () => { closeStage(); step = 0; renderBuilder(); };
  $("#rAgain").onclick = () => startRoll();
  $("#rShare").onclick = async () => {
    const txt = `🌀 ${name}\n` + recapRows().map(([a, c]) => `${a}: ${c}`).join("\n") + `\n${baht(p)} · Stone Shop by GTR`;
    try { await navigator.clipboard.writeText(txt); } catch {}
    toast(T("copied"));
  };
}

// «иконка + подпись» для компактных кнопок результата: первый токен строки — значок
function ico(txt) { const m = String(txt).match(/^(\S+)\s+(.+)$/); return m ? `<i aria-hidden="true">${m[1]}</i><span>${m[2]}</span>` : `<span>${txt}</span>`; }
// подпись рецепта для ключа корзины: одинаковые джойнты складываются в количество
function recipeKey(sp) {
  const o = { m: sp.method, z: sp.size, p: sp.paper, f: sp.filter, t: sp.method === "spliff" ? sp.tobacco : 0, s: sp.strains.map((x) => x.id + ":" + x.g).sort(), a: [...sp.addons].sort(), o: [...sp.toppings].sort() };
  return [...JSON.stringify(o)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);
}

// ——— корзина UI ———
function openCart() {
  const D = $("#drawer");
  const total = cart.reduce((a, c) => a + c.price * c.qty, 0);
  D.innerHTML = `<div class="hd"><h3>${T("cart")}</h3><button class="pill" id="dX">✕</button></div>
    <div class="items">${cart.length ? "" : `<div class="empty"><b>🌙</b>${T("empty")}<br><small>${T("emptyS")}</small></div>`}</div>
    ${cart.length ? `<div class="ft"><div class="tot"><span>${T("total")}</span><b>${baht(total)}</b></div><input class="field" id="tbl" maxlength="40" autocomplete="off" enterkeyhint="done" placeholder="${esc(T("table"))}"><button class="btn lime wide" id="dOrder">${T("order")}</button></div>` : ""}`;
  const tblIn = $("#tbl", D);
  if (tblIn) tblIn.value = readStr("stone.table"); // свойством, не в разметку: имя столика — свободный текст
  const list = $(".items", D);
  cart.forEach((c, i) => {
    const row = el("div", { class: "ci" });
    const cv = el("canvas"); cv.width = cv.height = 112;
    const g = cv.getContext("2d");
    if (c.kind === "j") {
      try {
        if (c.spec.method === "bong") drawBowl(g, c.spec, { x: 56, y: 50, s: 28, fill: 1 });
        else drawJoint(g, c.spec, { x: 56, y: 56, k: 0.75, angle: -0.6, appear: 1 });
      } catch (e) { console.warn(e); }
    } else {
      const it = strainById(c.id) || PRODUCTS.find((p) => p.id === c.id);
      if (it) g.drawImage(it.bud ? budThumb(it, 112) : productArt(it, 112), 0, 0);
    }
    row.appendChild(cv);
    row.insertAdjacentHTML("beforeend", `<div><div class="nm">${esc(c.name)}</div><div class="sm">${c.sub ? esc(c.sub.slice(0, 90)) + "<br>" : ""}${baht(c.price)}</div></div><div class="qty"><button data-a="-">−</button><span>${c.qty}</span><button data-a="+">+</button></div>`);
    row.querySelectorAll("[data-a]").forEach((b) => (b.onclick = () => { c.qty += b.dataset.a === "+" ? 1 : -1; if (c.qty <= 0) cart.splice(i, 1); saveCart(); openCart(); }));
    list.appendChild(row);
  });
  $("#dX").onclick = closeCart;
  const o = $("#dOrder");
  if (o) o.onclick = () => {
    const tbl = $("#tbl").value.trim().slice(0, 40);
    store("stone.table", tbl);
    const no = String(Math.floor(100 + Math.random() * 900));
    const orders = readJSON("stone.orders", [], Array.isArray);
    orders.unshift({ no, tbl, at: Date.now(), cart, total });
    store("stone.orders", orders.slice(0, 30));
    showTicket(orders[0]);
    emit("order:placed", orders[0]);
    cart = []; saveCart(); closeCart();
  };
  D.classList.add("on"); $("#ov").classList.add("on"); document.body.classList.add("lock");
}
function closeCart() { $("#drawer").classList.remove("on"); if (!$("#sheet").classList.contains("on")) { $("#ov").classList.remove("on"); document.body.classList.remove("lock"); } }
function showTicket(o) {
  const { no, tbl, total } = o;
  const K = $("#ticket");
  K.innerHTML = `<div class="tk"><div class="mono" style="font-size:11px;letter-spacing:.2em">STONE SHOP · ${T("tkTitle").toUpperCase()}</div><div class="no">#${esc(no)}</div><div style="font-weight:700;overflow-wrap:anywhere">${esc(tbl)}</div><hr>${o.cart.map((c) => `<div class="ln"><span>${c.qty}× ${esc(c.name)}</span><span>${baht(c.price * c.qty)}</span></div>`).join("")}<hr><div class="ln" style="font-weight:800;font-size:16px"><span>${T("total")}</span><span>${baht(total)}</span></div><p style="font-size:13px">${T("tkShow")}</p><button class="btn wide" style="background:#140f1c;color:#fff" id="tkX">${T("tkClose")}</button></div>`;
  K.classList.add("on");
  K.scrollTop = 0;
  $("#tkX").onclick = () => K.classList.remove("on");
}

// ——— запуск ———
function applyLang() {
  document.documentElement.lang = lang;
  $("#lang").textContent = lang === "ru" ? "EN" : "RU";
  document.querySelectorAll("[data-t]").forEach((e) => (e.textContent = T(e.dataset.t)));
  buildDeck();
  buildMenu();
}
function init() {
  applyLang();
  saveCart();
  bindMacro();
  bindBuilder();
  $("#lang").onclick = () => { setLang(lang === "ru" ? "en" : "ru"); applyLang(); };
  $("#cartBtn").onclick = openCart;
  $("#ov").onclick = () => { closeSheet(); closeCart(); };
  $("#fab").onclick = () => openBuilder();
  $("#sSkip").onclick = () => scene && scene.skip();
  $("#stage").addEventListener("dblclick", () => scene && !scene.done && scene.skip());
  document.addEventListener("click", (e) => {
    const go = e.target.closest("[data-go]");
    if (go) { if (go.dataset.go === "builder") openBuilder(); else document.getElementById("sec-flower").scrollIntoView({ behavior: "smooth" }); }
    const mc = e.target.closest("[data-macro]"); if (mc) openMacro(strainById(mc.dataset.macro));
    const op = e.target.closest("[data-open]"); if (op) openSheet(strainById(op.dataset.open));
    const cat = e.target.closest("[data-cat]"); if (cat) document.getElementById("sec-" + cat.dataset.cat).scrollIntoView({ behavior: "smooth" });
  });
  $("#dPrev").onclick = () => goDeck(deckIdx - 1);
  $("#dNext").onclick = () => goDeck(deckIdx + 1);
  // свайп слайдов
  let sx = null;
  $("#deck").addEventListener("touchstart", (e) => (sx = e.touches[0].clientX), { passive: true });
  $("#deck").addEventListener("touchend", (e) => { if (sx == null) return; const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 50) goDeck(deckIdx + (dx < 0 ? 1 : -1)); sx = null; });
  // дек вне экрана: не листаем слайды и не крутим тизер; вкладка вернулась — снова
  new IntersectionObserver(([e]) => { const was = deckOn; deckOn = e.isIntersecting; if (deckOn && !was) goDeck(deckIdx); }).observe($("#deck"));
  document.addEventListener("visibilitychange", () => { if (!document.hidden && teaserKick) teaserKick(); });
  // FAB появляется после героя
  const fab = $("#fab");
  addEventListener("scroll", () => fab.classList.toggle("on", scrollY > innerHeight * 0.7), { passive: true });
  // поворот/ресайз: сцена — сразу, макро и превью конструктора — после паузы (без растянутых подложек)
  let rzT = 0;
  addEventListener("resize", () => {
    if (scene) scene.resize();
    clearTimeout(rzT);
    rzT = setTimeout(() => {
      if ($("#macro").classList.contains("on")) refitMacro();
      if ($("#builder").classList.contains("on")) {
        drawPreview($("#bPrev"), spec);
        document.querySelectorAll("#bBody canvas.mini").forEach((c) => c._spec && drawPreview(c, c._spec));
      }
    }, 150);
  });
  Object.assign(api, { openSheet, closeSheet, openMacro, closeMacro, openBuilder, closeBuilder, closeStage, addToCart, openCart, closeCart, getSpec: () => spec, jointName, price, thcMg, level, blend, recapRows, startRoll, buildMenu, applyLang, getCart: () => cart });
  markReady();
  // ярлык PWA /stone/#roll: открыли конструктор — хэш убираем сразу (и на холодном старте, до подписки shell.js),
  // иначе перезагрузка снова откроет конструктор
  const route = () => {
    const h = location.hash;
    if (h === "#roll") { openBuilder(); history.replaceState(history.state, "", location.pathname + location.search); }
    emit("route", h);
  };
  addEventListener("hashchange", route);
  route();
}
init();
