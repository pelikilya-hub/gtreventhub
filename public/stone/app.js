import { STRAINS, PRODUCTS, CATS, TERPS, EFFECTS, COMMUNITY, FEEL, WEIGHTS, METHODS, SIZES, PAPERS, WRAPS, FILTERS, ADDONS, TOPPINGS, ROLL_FEE, LEVELS, FEEL_IC, TYPE_IC } from "./data.js";
import { budThumb, getModel, renderBud, hasThumb } from "./bud.js";
import { productArt } from "./art.js";
import { L, lang, T, tr, $, el, baht, strainById, buzz, fmtG, toast, setLang, extendLang, on, emit, api, markReady, reducedMotion, canvasDpr, idle, readJSON, readStr, store, esc } from "./core.js";
import { RollScene, drawPreview, drawJoint, paperTexture, drawBowl, Smoke } from "./roll.js";
import { createRoll } from "./roll3d/host.js"; // 3D-скрутка (WebGL), если устройство и рецепт позволяют; иначе — RollScene
import { lazyArt, cachedRender, whenNear } from "./thumbs.js";
import { ic, ib, ibEl, lbl, setLabel, setPressed, setNum, setBadge } from "./ui.js";

// Кнопки экранов меню — только иконки GTR (ui.js ib): имя действия живёт в aria-label + title
// (ключи lbl.*, ui.js переводит их заново при смене языка; на тач — подсказка по долгому нажатию).
// Слова остаются только там, где это содержимое: заголовки, описания, тосты, строки чека.
extendLang({
  ru: {
    "lbl.scAdd1g": "Добавить 1 г в заказ: {name}", "lbl.scSoldItem": "Закончилось: {name}",
    scIncl: "включено", mgU: "мг", scMax4: "Максимум 4 сорта", scSold: "Закончилось — скоро завезём",
    scRating: "Рейтинг {r} · отзывов: {n}", scView: "Вид", scLamp: "Свет",
    scCopyFail: "Не получилось скопировать рецепт",
    s3l: "Выбери сорта, бумагу, фильтр, способ, добавки и топпинги — и смотри, как мы его крутим. Потом можно поджечь.",
    // подсказки больше не ссылаются на слова кнопок: кнопки теперь только иконки
    st6h: "Проверь состав и жми красную кнопку внизу.",
    phsLit: "ТАПНИ ПО ДЖОЙНТУ — ЕЩЁ ЗАТЯЖКА", phsLitB: "ТАПНИ ПО КОЛБЕ — ПОЙДУТ ПУЗЫРИ",
  },
  en: {
    "lbl.scAdd1g": "Add 1 g to the order: {name}", "lbl.scSoldItem": "Sold out: {name}",
    mgU: "mg", scIncl: "included", scMax4: "Max 4 strains", scSold: "Sold out — more coming soon",
    scRating: "Rating {r} · {n} reviews", scView: "View", scLamp: "Light",
    scCopyFail: "Couldn’t copy the recipe",
    s3l: "Pick strains, paper, filter, method, add-ins and toppings — then watch us roll it. Then light it up.",
    st6h: "Check the recipe and hit the red button below.",
    phsLit: "TAP THE JOINT FOR ANOTHER PUFF", phsLitB: "TAP THE BEAKER AND WATCH IT BUBBLE",
  },
});
// число для кнопок (฿ — отдельно, .b-cur): «1,820»
const nf = (n) => Math.round(n).toLocaleString("en-US");
// плашка-факт: иконка + число, имя — в aria-label/title (долгое нажатие показывает подсказку)
const fact = (icon, val, name, cls = "") => `<span class="fact${cls ? " " + cls : ""}" role="img" aria-label="${esc(name)}" title="${esc(name)}" data-tip>${ic(icon)}${val != null && val !== "" ? `<b>${val}</b>` : ""}</span>`;
// список «иконка + слово» (эффекты, ощущения): это описание, а не кнопки
const icList = (items, cls = "") => `<ul class="ic-list${cls ? " " + cls : ""}">${items.map(([i, t]) => `<li>${ic(i)}<span>${t}</span></li>`).join("")}</ul>`;
const soldMsg = () => { const t = T("dSoldToast"); return t && t !== "dSoldToast" ? t : T("scSold"); };
// прокрутка к разделу: «уменьшить движение» — прыжком, без анимации (reducedMotion — живая привязка из core.js)
const smoothB = () => (reducedMotion ? "auto" : "smooth");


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
  if (item.bud) return { indica: "rgba(255,90,78,0.24)", sativa: "rgba(245,184,61,0.2)" }[item.type] || "rgba(217,219,224,0.16)";
  return { drinks: "rgba(255,178,46,0.25)", cocktails: "rgba(229,35,27,0.28)", tobacco: "rgba(200,140,60,0.2)", hash: "rgba(200,140,60,0.25)", edibles: "rgba(255,122,26,0.22)", prerolls: "rgba(255,52,39,0.22)", gear: "rgba(201,203,208,0.18)" }[item.cat] || "rgba(229,35,27,0.15)";
};

// ——— корзина ———
// из localStorage берём только целые строки корзины: битая запись не должна ронять меню
const okLine = (c) => c && typeof c === "object" && typeof c.key === "string" && typeof c.name === "string" && Number.isFinite(c.price) && c.price >= 0 && Number.isInteger(c.qty) && c.qty > 0 && (c.kind !== "j" || (c.spec && typeof c.spec === "object"));
let cart = readJSON("stone.cart", [], Array.isArray).filter(okLine).map((c) => (c.kind === "j" ? { ...c, spec: cleanSpec(c.spec) } : c));
// счётчик — бейдж на срезанном углу кнопки корзины; имя кнопки — «Заказ, позиций: N»
const saveCart = () => {
  store("stone.cart", cart);
  const n = cart.reduce((a, c) => a + c.qty, 0), b = $("#cartBtn");
  setBadge(b, n);
  setLabel(b, "lbl.cart", { n });
  emit("cart:changed", cart);
};
// имя строки на ТЕКУЩЕМ языке: вес («· 1 г / · 1 g») и «Джойнт/Joint» собираем при показе из ключа и каталога.
// Сохранённое c.name не трогаем — его (по-русски) берёт order.js для бармена.
function lineName(c) {
  if (c.kind === "j") {
    const m = /«(.*)»\s*$/.exec(c.name || "");
    const noun = (c.spec && T("jointNms")[c.spec.method]) || T("jointNm");
    return m ? `${noun} «${m[1]}»` : c.name;
  }
  const k = String(c.key), at = k.indexOf("@"), g = at >= 0 ? Number(k.slice(at + 1)) : NaN;
  if (!(g > 0)) return c.name;
  const it = strainById(c.id) || PRODUCTS.find((p) => p.id === c.id);
  const base = it ? it.name : String(c.name).replace(/ · [\d.]+ \S+$/, "");
  return `${base} · ${fmtG(g)} ${T("grams")}`;
}
function addToCart(item) {
  const same = cart.find((c) => c.key === item.key);
  if (same) same.qty += 1; else cart.push({ ...item, qty: 1 });
  saveCart();
  buzz(15);
  const b = $("#cartBtn"); b.classList.remove("is-bump"); void b.offsetWidth; b.classList.add("is-bump");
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
    <div class="bgfx hero-bg hero-store" aria-hidden="true"></div>
    <div class="kicker">${T("s1k")}</div>
    <div class="mega"><span class="g">${T("s1t")[0]}</span><br><span class="o">${T("s1t")[1]}</span></div>
    <div class="lead">${T("s1l")}</div>
    <div class="cta">${ib({ ic: "menu", label: "lbl.menu", cls: "b-primary xl", attrs: { "data-go": "menu" } })}${ib({ ic: "roll", label: "lbl.roll", cls: "b-glass xl", attrs: { "data-go": "builder" } })}</div>
  </div>
  <div class="slide s2">
    <div class="bgfx hero-bg hero-den" aria-hidden="true"></div>
    <div class="budstage"><div class="ring"></div><canvas class="hero-bud" width="900" height="900"></canvas></div>
    <div class="kicker">${T("s2k")}</div>
    <div class="mega" style="--fs2:${star.name.length > 14 ? "clamp(34px,9vw,100px)" : "clamp(44px,12vw,130px)"};--mw:${Math.max(4, ...star.name.split(" ").map((w) => w.length))}"><span class="p">${nm1}</span><br>${nmR.join(" ")}</div>
    <div class="lead">${T("s2l")}</div>
    <div class="stat-row facts">${fact("thc", star.thc + "%", `${T("thc")} ${star.thc}%`)}${fact(TYPE_IC[star.type], null, T(star.type), "t-" + star.type)}${fact("weight", `1 · ${nf(star.price)}<small>฿</small>`, `1 ${T("grams")} · ${baht(star.price)}`)}</div>
    <div class="cta">${ib({ ic: "macro", label: "lbl.macro", cls: "b-primary xl", attrs: { "data-macro": star.id } })}${ib({ ic: "arrow-right", label: "lbl.openStrain", cls: "b-glass xl", attrs: { "data-open": star.id } })}</div>
  </div>
  <div class="slide s3">
    <div class="bgfx hero-bg hero-lounge" aria-hidden="true"></div>
    <canvas class="teaser"></canvas>
    <div class="kicker">${T("s3k")}</div>
    <div class="mega" style="font-size:clamp(48px,13vw,150px)">${T("s3t")[0]}<br><span class="g">${T("s3t")[1]}</span></div>
    <div class="lead">${T("s3l")}</div>
    <div class="cta">${ib({ ic: "roll", label: "lbl.roll", cls: "b-primary xl", attrs: { "data-go": "builder" } })}</div>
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
  $("#ticker").innerHTML = [...tick, ...tick].map((x) => `${x}<em>${ic("spark")}</em>`).join("");
  goDeck(0);
  startTeaser($(".teaser", S));
}
// рендеры слайдов 2–3 (stone.css: --hero-img только у .hero-bg.ld) грузим не на первом экране:
// текущий — сразу, следующий — в простое после load, чтобы к автолистанию (7 с) он уже был
let pageLoaded = document.readyState === "complete";
if (!pageLoaded) addEventListener("load", () => { pageLoaded = true; warmNext(); }, { once: true });
function warmSlide(k) { $("#slides").children[(k + 3) % 3]?.querySelector(".hero-bg")?.classList.add("ld"); }
function warmNext() {
  if (!pageLoaded) return;
  // следующий — в первый простой, предыдущий («назад» со слайда 1 ведёт на 3) — чуть позже
  idle(() => { warmSlide(deckIdx + 1); setTimeout(() => idle(() => warmSlide(deckIdx - 1), 3000), 2500); }, 3000);
}
function goDeck(i) {
  deckIdx = (i + 3) % 3;
  warmSlide(deckIdx);
  warmNext();
  $("#slides").style.transform = `translateX(${-deckIdx * 100}%)`;
  // .is-on: only the current slide's render runs its slow zoom (stone.css .hero-bg)
  [...$("#slides").children].forEach((s, k) => s.classList.toggle("is-on", k === deckIdx));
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
  // категории — иконки-вкладки (b-chip); активная — красная обводка + полоса снизу (.on + aria-current="location", IO ниже)
  nav.innerHTML = CATS.map((c) => ib({ ic: c.ic, label: "lbl.category", vars: { name: c[lang] }, cls: "b-chip cat", attrs: { "data-cat": c.id } })).join("");
  const M = $("#menu");
  M.innerHTML = "";
  for (const c of CATS) {
    const sec = el("section", { class: "sec", id: "sec-" + c.id });
    const items = c.id === "flower" ? STRAINS : PRODUCTS.filter((p) => p.cat === c.id);
    sec.innerHTML = `<h2>${ic(c.ic, "h2-ic")}${c[lang]}<small>${String(items.length).padStart(2, "0")}</small></h2>`;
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
        // активный раздел — не только цветом: aria-current="location" для скринридера
        nav.querySelectorAll(".cat").forEach((b) => {
          const cur = b.dataset.cat === id;
          b.classList.toggle("on", cur);
          if (cur) b.setAttribute("aria-current", "location"); else b.removeAttribute("aria-current");
        });
        const on = nav.querySelector(".cat.on");
        on && on.scrollIntoView({ inline: "center", block: "nearest", behavior: smoothB() });
      }
    });
  }, { rootMargin: "-40% 0px -55% 0px" });
  M.querySelectorAll(".sec").forEach((s) => io.observe(s));
  emit("menu:rendered", M);
}
// карточка: вся площадь открывает шторку (растянутая кнопка .card-open для клавиатуры и скринридера),
// сверху — плашки ТГК и типа, рейтинг, цена и красная «в корзину» (шишки и весовые — сразу 1 г)
function card(it) {
  const sold = it.stock === false, byG = !!(it.bud || it.unit);
  const b = el("div", { class: "card b-frame" + (it.photo ? " has-ph" : ""), "data-id": it.id });
  b.style.setProperty("--glow", glowOf(it));
  const art = el("div", { class: "art" });
  art.appendChild(artCanvas(it, 360));
  if (it.bud) art.insertAdjacentHTML("beforeend", fact("thc", it.thc + "%", `${T("thc")} ${it.thc}%`, "c-tag") + fact(TYPE_IC[it.type], null, T(it.type), "c-tag t2 t-" + it.type));
  b.appendChild(art);
  const sub = it.bud ? tr(it.flavor).split(",")[0] : tr(it.desc).split(/[.,](?!\d)/)[0]; // «0.7 г» не рвём по точке
  const cm = it.bud && COMMUNITY[it.id];
  const nRev = cm ? (cm.reviews >= 1000 ? (cm.reviews / 1000).toFixed(1) + "k" : String(cm.reviews)) : "";
  const add = ib({
    ic: "cart-add", cls: "b-primary c-add",
    label: sold ? "lbl.scSoldItem" : byG ? "lbl.scAdd1g" : "lbl.addItem", vars: { name: it.name },
    title: sold ? "lbl.soldOut" : byG ? "lbl.add1g" : "lbl.addOne",
    attrs: sold ? { "aria-disabled": "true" } : {},
  });
  b.insertAdjacentHTML("beforeend", `<div class="meta">
    ${cm ? `<div class="rate" role="img" aria-label="${esc(T("scRating").replace("{r}", cm.rating.toFixed(1)).replace("{n}", cm.reviews))}" title="${esc(T("scRating").replace("{r}", cm.rating.toFixed(1)).replace("{n}", cm.reviews))}" data-tip>${ic("star", "is-filled")}${cm.rating.toFixed(1)} <small>${nRev}</small></div>` : ""}
    <div class="nm">${it.name}</div>
    <div class="sub">${sub}</div>
    <div class="row"><span class="pr">${nf(it.price)}<i>฿</i>${byG ? `<small>${T("perG")}</small>` : ""}</span>${add}</div>
  </div>
  <button class="card-open" type="button" aria-label="${esc(lbl("lbl.openItem", { name: it.name }))}" data-lbl="lbl.openItem" data-lbl-vars="${esc(JSON.stringify({ name: it.name }))}" data-lbl-title="off"></button>`);
  b.addEventListener("click", (e) => {
    if (e.target.closest(".d-cmp")) return;
    if (e.target.closest(".c-add")) {
      if (it.stock === false) { toast(soldMsg()); buzz(30); return; }
      // ключ и подпись — как у шторки с весом 1 г: тот же товар складывается в количество
      if (byG) addToCart({ key: it.id + "@1", kind: it.bud ? "s" : "p", id: it.id, name: `${it.name} · 1 ${T("grams")}`, price: it.price });
      else addToCart({ key: it.id, kind: "p", id: it.id, name: it.name, price: it.price });
      toast(`${T("added")}: ${it.name}`);
      return;
    }
    openSheet(it);
  });
  return b;
}
function banner() {
  const d = el("div", { class: "builder-banner" });
  d.innerHTML = `<div class="kicker">${T("bannerK")}</div><h3>${T("bannerT")}</h3><p>${T("bannerP")}</p>${ib({ ic: "roll", label: "lbl.roll", cls: "b-primary xl" })}<canvas></canvas>`;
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
  const cm = isBud && COMMUNITY[it.id];
  const sum = () => (w ? it.price * w : it.price);
  const canMacro = isBud || !!it.photoFull;
  S.innerHTML = `<div class="grab"></div>
    <div class="sh-art" style="--glow:${glowOf(it)}"></div>
    ${ib({ ic: "close", label: "lbl.close", cls: "b-glass sh-x", id: "shX" })}
    <div class="sh-body">
      <h3>${it.name}</h3>
      ${isBud ? `<div class="facts sh-facts">${fact(TYPE_IC[it.type], null, `${T(it.type)} · ${it.sativa}% sativa`, "t-" + it.type)}${fact("thc", it.thc + "%", `${T("thc")} ${it.thc}%`)}${fact("cbd", it.cbd + "%", `${T("cbd")} ${it.cbd}%`)}${cm ? fact("star", cm.rating.toFixed(1), T("scRating").replace("{r}", cm.rating.toFixed(1)).replace("{n}", cm.reviews), "amber") : ""}</div>` : ""}
      ${isBud ? `<div class="orig">${tr(it.origin)}</div>` : ""}
      <p>${tr(it.desc)}</p>
      ${isBud ? budDetails(it) : ""}
      ${w ? `<div class="sh-w" role="radiogroup" aria-label="${esc(T("weight"))}"><span class="sh-w-ic" role="img" aria-label="${esc(T("weight"))}, ${T("grams")}" title="${esc(T("weight"))}, ${T("grams")}" data-tip>${ic("weight")}</span>${weights.map((x) => ib({ num: String(x), label: "lbl.weight", vars: { g: x }, cls: "b-chip num", attrs: { role: "radio", "aria-checked": String(x === w), "data-w": x } })).join("")}</div>` : ""}
      <div class="sh-actions">
        ${canMacro ? ib({ ic: "macro", label: "lbl.macro", cls: "b-ghost lg", id: "shM" }) : ""}
        ${isBud ? ib({ ic: "roll", label: "lbl.intoJoint", cls: "b-ghost lg", id: "shJ" }) : ""}
        ${ib({ ic: "cart-add", num: nf(sum()), cur: "฿", label: "lbl.addToOrder", vars: { p: nf(sum()) }, cls: "b-primary lg sh-add", id: "shAdd" })}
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
  $("#shX").onclick = closeSheet;
  S.querySelectorAll("[data-w]").forEach((b) => (b.onclick = () => {
    w = +b.dataset.w;
    S.querySelectorAll("[data-w]").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    const add = $("#shAdd");
    setNum(add, nf(sum()), "฿");
    setLabel(add, "lbl.addToOrder", { p: nf(sum()) });
    buzz();
  }));
  $("#shAdd").onclick = (e) => {
    // шторка закрывается анимацией — второй тап по той же кнопке не должен добавить ещё одну
    e.currentTarget.disabled = true;
    addToCart({ key: it.id + (w ? "@" + w : ""), kind: isBud ? "s" : "p", id: it.id, name: it.name + (w ? ` · ${w} ${T("grams")}` : ""), price: sum() });
    toast(`${T("added")}: ${it.name}`);
    closeSheet();
  };
  const j = $("#shJ");
  if (j) j.onclick = () => { closeSheet(); openBuilder({ addStrain: it.id }); };
  // макро: у фото-товаров photos.js кладёт в .sh-art свою кнопку (режим по текущему слайду, прогрев 2K) —
  // ряд действий жмёт её; без неё — процедурное 3D
  const mb = $("#shM");
  if (mb) {
    const own = () => art.querySelector(".macro-btn");
    mb.onclick = () => { const o = own(); if (o) o.click(); else openMacro(it); };
    for (const ev of ["pointerenter", "pointerdown", "focus"]) mb.addEventListener(ev, () => own()?.dispatchEvent(new Event(ev)), { once: true, passive: true });
  }
  $("#ov").classList.add("on");
  S.classList.add("on");
  document.body.classList.add("lock");
  S.scrollTop = 0;
  emit("sheet:open", { item: it, el: S });
  iconizePhSeg(S);
}
// photos.js рисует в шторке переключатель «Фото | 3D» подписями. Пока он без иконок — переводим его
// в сегмент GTR (иконки, aria-checked); кнопки, их обработчики и класс .on остаются за photos.js.
function iconizePhSeg(S) {
  const seg = S.querySelector(".sh-art .ph-seg");
  if (!seg || seg.querySelector("svg.ic")) return;
  seg.classList.add("b-seg", "b-glass-group");
  seg.setAttribute("role", "radiogroup");
  seg.setAttribute("aria-label", T("scView"));
  const btns = [...seg.querySelectorAll("button[data-i]")];
  for (const b of btns) {
    const three = b.dataset.i === "1";
    b.classList.add("b", "b-ic");
    b.setAttribute("type", "button");
    b.setAttribute("role", "radio");
    b.innerHTML = ic(three ? "3d" : "photo");
    setLabel(b, three ? "lbl.tab3d" : "lbl.tabPhoto");
  }
  const sync = () => btns.forEach((b) => b.setAttribute("aria-checked", String(b.classList.contains("on"))));
  sync();
  new MutationObserver(sync).observe(seg, { subtree: true, attributes: true, attributeFilter: ["class"] });
}
function budDetails(it) {
  const terps = Object.entries(it.terps).sort((a, b) => b[1] - a[1]);
  return `<div class="spec-l"><span>${T("indica")}</span><span>${T("sativa")}</span></div>
    <div class="spectrum"><i style="left:${it.sativa}%"></i></div>
    <div class="lbl">${T("effects")}</div>
    ${icList(it.effects.map((e) => [EFFECTS[e].ic, EFFECTS[e][lang]]))}
    <div class="lbl">${T("flavor")}</div><div>${tr(it.flavor)}</div>
    ${communityBlock(it)}
    <div class="lbl">${T("terps")}</div>
    <div class="terps">${terps.map(([k, v]) => `<div class="terp"><span>${ic(TERPS[k].ic)}${TERPS[k][lang]}</span><span class="tbar"><i style="width:${v * 100}%;background:${TERPS[k].color}"></i></span><small>${tr(TERPS[k].note)}</small></div>`).join("")}</div>`;
}
function communityBlock(it) {
  const c = COMMUNITY[it.id];
  if (!c) return "";
  const full = Math.round(c.rating * 2) / 2;
  const stars = [1, 2, 3, 4, 5].map((i) => (i <= full ? ic("star", "is-filled on") : i - 0.5 === full ? ic("star-half", "on") : ic("star-outline"))).join("");
  const f = (k) => FEEL[k][lang === "ru" ? 0 : 1];
  const rate = T("scRating").replace("{r}", c.rating.toFixed(1)).replace("{n}", c.reviews.toLocaleString("en-US"));
  return `<div class="comm b-frame">
    <div class="comm-h"><div><div class="lbl" style="margin:0">${T("community")}</div><div class="stars" role="img" aria-label="${esc(rate)}" title="${esc(rate)}" data-tip>${stars}<b>${c.rating.toFixed(1)}</b><small>${c.reviews.toLocaleString("en-US")}</small></div></div>
    <a class="b b-ic b-ghost" href="${c.url}" target="_blank" rel="noopener" data-lbl="lbl.leafly" aria-label="${esc(lbl("lbl.leafly"))}" title="${esc(lbl("lbl.leafly"))}">${ic("external")}</a></div>
    <p class="say">«${tr(c.say)}»</p>
    <div class="comm-g"><div><small>${T("feel")}</small>${icList(c.feel.map((k) => [FEEL_IC[k] || "ic-fx-happy", f(k)]))}</div>
    <div><small>${T("neg")}</small>${icList(c.neg.map((k) => [FEEL_IC[k] || "ic-fx-dizzy", f(k)]), "neg")}</div></div>
    <div class="comm-l"><span>${ic("lineage")}${tr(c.lineage)}</span><span>${ic("taste")}${tr(c.flav)}</span>${c.ref ? `<span>${ic("info")}${T("refNote")} ${c.ref}</span>` : ""}<span>${ic("chart")}${T("medTHC")} ${c.thc}% · ${T("ourTHC")} ${it.thc}%</span></div>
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
  M.touched = false; // гость сам тронул зум/кадр — интро-наезд больше не перебивает его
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
  paintLamps();
  const amb = it.bud?.amber ?? 0, clear = 0.18, cloudy = Math.max(0, 1 - amb - clear);
  $("#mTri").innerHTML = it.bud ? T("tri").map((n, i) => `<span><i class="tri-d t${i}" aria-hidden="true"></i>${n} <b>${Math.round([clear, cloudy, amb][i] * 100)}%</b></span>`).join("") : "";
  // «Фото | 3D»: только у шишек с 2K-снимком (у гаша 3D-модели нет)
  const mm = $("#mMode");
  mm.hidden = !(it.photoFull && it.bud && api.drawPhoto);
  mm.setAttribute("aria-label", T("scView"));
  mm.querySelectorAll("[data-m]").forEach((b) => { b.setAttribute("aria-checked", String(b.dataset.m === M.mode)); b.classList.remove("pulse"); });
  const h = $("#mHelp"); h.textContent = T("help"); h.style.opacity = 1; setTimeout(() => (h.style.opacity = 0), 3500);
  emit("macro:open", { item: it, mode: M.mode });
  if (M.mode === "photo") {
    const g = cv.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = "#060708"; g.fillRect(0, 0, cv.width, cv.height);
    api.loadPhoto(it.photoFull).then((img) => {
      if (M.it !== it || M.mode !== "photo" || !box.classList.contains("on")) return;
      M.img = img;
      M.ar = img.naturalWidth / img.naturalHeight;
      M.S0 = Math.min(M.h, M.w / M.ar);  // «contain»
      M.minS = M.S0 * 0.9; M.maxS = Math.max(M.S0 * 3, (img.naturalHeight / dpr) * 1.6);  // до ~1.6× исходника, дальше — ∞ 3D
      M.S = M.S0; M.cx = M.w / 2; M.cy = M.h / 2;
      // гость уже двигал зум, пока грузился снимок: та же доля шкалы, но в диапазоне фото
      M.stepUntil = 0; // цель шага «+/−» была в масштабе 3D — не продолжаем от неё
      if (M.touched) { cancelAnimationFrame(M.anim); M.S = M.minS * Math.pow(M.maxS / M.minS, Math.min(1, Math.max(0, +$("#mRange").value || 0))); }
      fullRender();
      emit("macro:ready", { item: it, mode: M.mode });
      // наезд на саму шишку (photos.js знает, где она на кадре)
      const tS = Math.min(M.maxS, Math.max(M.S0 * 1.3, Math.max(M.h, M.w / M.ar) * 0.86));
      const tv = api.photoView ? api.photoView(img, { w: M.w, h: M.h, S0: M.S0, maxS: M.maxS }) : { S: tS, cx: M.w / 2, cy: M.h * 0.47 };
      if (!M.touched) M.introT = setTimeout(() => { if (!M.touched) animateTo(tv, 1400); }, 250);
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
  M.introT = setTimeout(() => { if (!M.touched) animateTo(target, 1400); }, 350);
}
// любой жест или контрол зума: снять отложенный и идущий интро-наезд, дальше камера — у гостя
function stopIntro() {
  M.touched = true;
  clearTimeout(M.introT); M.introT = 0;
  cancelAnimationFrame(M.anim);
  M.stepUntil = 0;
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
const LAMPS = { studio: ["lamp-studio", "lbl.lampStudio"], uv: ["lamp-uv", "lbl.lampUv"], sun: ["lamp-sun", "lbl.lampSun"] };
function paintLamps() {
  const box = $("#mLamps");
  box.setAttribute("aria-label", T("scLamp"));
  box.innerHTML = Object.entries(LAMPS).map(([l, [i, k]]) => ib({ ic: i, label: k, attrs: { role: "radio", "aria-checked": String(l === M.lamp), "data-l": l } })).join("");
  box.querySelectorAll("[data-l]").forEach((b) => (b.onclick = () => {
    M.lamp = b.dataset.l;
    box.querySelectorAll("[data-l]").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    fullRender(); buzz();
  }));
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
  o.fillStyle = M.lamp === "uv" ? "#0a0418" : "#060708";
  o.fillRect(0, 0, off.width, off.height);
  bokeh(o, off.width, off.height);
  renderBud(o, getModel(M.it), { cx: M.cx * d, cy: M.cy * d, S: M.S * d, w: off.width, h: off.height, lamp: M.lamp });
  M.snap = { c: off, S: M.S, cx: M.cx, cy: M.cy };
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.drawImage(off, 0, 0);
  updHud();
}
function bokeh(o, w, h) {
  const cols = M.lamp === "uv" ? ["rgba(139,92,255,", "rgba(0,229,255,"] : M.lamp === "sun" ? ["rgba(255,180,80,", "rgba(255,230,160,"] : ["rgba(255,52,39,", "rgba(241,239,234,"];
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
  g.fillStyle = "#060708"; g.fillRect(0, 0, cv.width, cv.height);
  g.setTransform(k, 0, 0, k, (M.cx - s.cx * k) * d, (M.cy - s.cy * k) * d);
  g.drawImage(s.c, 0, 0);
  updHud();
  clearTimeout(M.timer);
  M.timer = setTimeout(fullRender, 140);
}
function updHud() {
  const z = M.S / M.S0;
  const ph = M.mode === "photo";
  // показания объектива без слов: кратность и фокусное (у фото — подпись photos.js)
  $("#mZoom").textContent = `×${z.toFixed(1)} · ${ph ? T("phHud") || "photo" : z > 6 ? "200 mm" : z > 2.5 ? "100 mm" : "50 mm"}`;
  const r = $("#mRange"), v = Math.log(M.S / M.minS) / Math.log(M.maxS / M.minS);
  r.value = v;
  r.style.setProperty("--v", (Math.min(1, Math.max(0, v)) * 100).toFixed(1) + "%");
  $("#mOut").setAttribute("aria-disabled", String(M.S <= M.minS * 1.001));
  $("#mIn").setAttribute("aria-disabled", String(M.S >= M.maxS * 0.999));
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
    const u = Math.min(1, Math.max(0, (now - t0) / dur)), e = 1 - Math.pow(1 - u, 3); // метка кадра бывает раньше t0 — без отката назад
    M.S = s0.S + (t.S - s0.S) * e; M.cx = s0.cx + (t.cx - s0.cx) * e; M.cy = s0.cy + (t.cy - s0.cy) * e;
    quickDraw();
    if (u < 1) M.anim = requestAnimationFrame(step);
  };
  M.anim = requestAnimationFrame(step);
}
function bindMacro() {
  const cv = $("#macroCv");
  $("#mClose").onclick = closeMacro;
  cv.addEventListener("wheel", (e) => { e.preventDefault(); stopIntro(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
  let lastTap = 0, pinch = null;
  cv.addEventListener("pointerdown", (e) => {
    cv.setPointerCapture(e.pointerId);
    stopIntro();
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
    stopIntro();
    const nS = M.minS * Math.pow(M.maxS / M.minS, +e.target.value);
    zoomAt(M.w / 2, M.h / 2, nS / M.S);
  });
  // «−» и «+» у ползунка — шаг зума к центру кадра
  const zoomStep = (f) => {
    // шаг — от цели идущего шага (три быстрых «+» = три шага), а не от промежуточного кадра анимации
    const now = performance.now(), from = now < (M.stepUntil || 0) ? M.stepTo : M.S;
    stopIntro();
    const nS = Math.max(M.minS, Math.min(M.maxS, from * f)), k = nS / M.S, px = M.w / 2, py = M.h / 2;
    if (Math.abs(k - 1) < 1e-3) return;
    M.stepTo = nS; M.stepUntil = now + 320;
    animateTo({ S: nS, cx: px - (px - M.cx) * k, cy: py - (py - M.cy) * k }, 320);
    buzz();
  };
  $("#mOut").onclick = () => zoomStep(1 / 1.6);
  $("#mIn").onclick = () => zoomStep(1.6);
  $("#mMode").querySelectorAll("[data-m]").forEach((b) => (b.onclick = () => { if (M.it && b.dataset.m !== M.mode) { buzz(12); openMacro(M.it, { mode: b.dataset.m }); } }));
  // у края фото-зума подсказываем 3D: дальше рисует бесконечная модель
  on("macro:zoom", ({ mode, atMax }) => $("#mMode [data-m=proc]")?.classList.toggle("pulse", mode === "photo" && atMax));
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

// иконки шагов на рельсе: способ, бумага и фильтр показывают выбранный вариант
function stepIcons() {
  const m = METHODS.find((x) => x.id === spec.method);
  const p = (spec.method === "blunt" ? WRAPS : PAPERS).find((x) => x.id === spec.paper);
  const f = FILTERS.find((x) => x.id === spec.filter);
  return ["cat-flower", m?.ic || "m-cone", p?.ic || "paper", f?.ic || "f-crutch", "step-addons", "step-toppings", "step-roll"];
}
function renderBuilder() {
  if (skipStep(step)) step = Math.min(6, step + 1);
  autoSize();
  store("stone.spec", spec);
  const steps = T("steps"), icons = stepIcons(), rail = $("#bSteps");
  rail.setAttribute("aria-label", T("builderSub"));
  rail.style.setProperty("--done", ((step / 6) * 100).toFixed(1) + "%");
  // пройдено — ✓ в углу, текущий горит (aria-current), впереди — серые, пропущенные (бонг) — перечёркнуты
  rail.innerHTML = steps.map((n, i) => ib({
    ic: icons[i], label: "lbl.step", vars: { n: i + 1, name: n }, title: `0${i + 1} · ${n}`,
    cls: "b-ic b-step" + (i < step && !skipStep(i) ? " is-done" : "") + (skipStep(i) ? " is-skip" : ""),
    attrs: { role: "tab", "aria-selected": String(i === step), "aria-current": i === step ? "step" : null, "aria-disabled": skipStep(i) ? "true" : null, "data-s": i },
  })).join("");
  rail.querySelectorAll("[data-s]").forEach((b) => (b.onclick = () => { const s = +b.dataset.s; if (skipStep(s)) return; if (s > 0 && !spec.strains.length) return toast(T("needStrain")); step = s; renderBuilder(); }));
  if (rail.scrollWidth > rail.clientWidth + 1) rail.querySelector("[aria-current=step]")?.scrollIntoView({ inline: "center", block: "nearest" });
  // «Дальше» → на последнем шаге большая красная «Скрутить!» (FAB)
  const nx = $("#bNext"), last = step === 6;
  nx.className = last ? "b b-ic b-fab" : "b b-ic b-primary lg";
  nx.innerHTML = ic(last ? "roll" : "next");
  setLabel(nx, last ? "lbl.rollIt" : "lbl.stepNext");
  $("#bBack").style.visibility = step === 0 ? "hidden" : "visible";
  const B = $("#bBody");
  B.innerHTML = "";
  [stepStrains, stepMethod, stepPaper, stepFilter, stepAddons, stepToppings, stepRecap][step](B);
  updateSummary();
  B.parentElement.scrollTop = 0;
}
function updateSummary() {
  autoSize();
  store("stone.spec", spec);
  requestAnimationFrame(() => drawPreview($("#bPrev"), spec));
  $("#bPrice").innerHTML = `${nf(price())}<span>฿</span>`;
  const sz = SIZES.find((x) => x.id === spec.size);
  $("#bGrams").textContent = spec.strains.length ? `${fmtG(fillG())} ${T("grams")} · ${isBong() ? T("jointNms").bong : sz.name}` : T("needStrain");
  const lv = level(), mg = Math.round(thcMg());
  const nm = `${T("strength")}: ${T("lvl")[lv]} · ${T("thc")} ≈ ${mg} ${T("mgU")}`;
  $("#bMeter").innerHTML = spec.strains.length ? `<span class="lv" role="img" aria-label="${esc(nm)}" title="${esc(nm)}" data-tip>${ic(LEVELS[lv].ic)}≈${mg} mg</span>` : "";
  const cap = spec.strains.length ? capIssue() : null;
  $("#bWarn").textContent = cap ? cap.msg : "";
  $("#bNext").setAttribute("aria-disabled", String(!spec.strains.length || (!!cap && step === 6)));
}
const head = (B, t, h) => B.insertAdjacentHTML("beforeend", `<div class="st-h"><span class="st-i">0${step + 1}</span><h4>${T(t)}</h4></div><p class="hint">${T(h)}</p>`);

function stepStrains(B) {
  head(B, "st0", "st0h");
  for (const st of STRAINS) {
    const sel = spec.strains.find((s) => s.id === st.id);
    const r = el("div", { class: "srow b-frame" + (sel ? " on" : "") });
    r.appendChild(artCanvas(st, 140));
    r.insertAdjacentHTML("beforeend", `<div><div class="nm">${st.name}</div><div class="sm">${T(st.type)} · ${st.thc}% · ${nf(st.price)} ฿${T("perG")}</div></div>${ib({ ic: "plus", icOn: "check", label: "lbl.strainAdd", labelOn: "lbl.strainRemove", vars: { name: st.name }, pressed: !!sel, cls: "tg" })}`);
    if (sel) {
      // граммы: «−» · ползунок · «+» (шаг 0.1 г), значение — подписью
      const gr = el("div", { class: "gram" });
      gr.innerHTML = `${ib({ ic: "minus", label: "lbl.gramsLess", cls: "b-ghost g-dn" })}<input type="range" class="b-range" min="0.1" max="2" step="0.1" value="${sel.g}">${ib({ ic: "plus", label: "lbl.gramsMore", cls: "b-ghost g-up" })}<b>${fmtG(sel.g)} ${T("grams")}</b>`;
      const inp = gr.querySelector("input");
      const setG = (g) => {
        sel.g = Math.min(2, Math.max(0.1, Math.round(g * 10) / 10));
        inp.value = sel.g;
        inp.style.setProperty("--v", (((sel.g - 0.1) / 1.9) * 100).toFixed(1) + "%");
        gr.querySelector("b").textContent = `${fmtG(sel.g)} ${T("grams")}`;
        gr.querySelector(".g-dn").setAttribute("aria-disabled", String(sel.g <= 0.1));
        gr.querySelector(".g-up").setAttribute("aria-disabled", String(sel.g >= 2));
      };
      setG(sel.g);
      inp.oninput = () => { setG(+inp.value); updateSummary(); };
      gr.querySelector(".g-dn").onclick = () => { setG(sel.g - 0.1); buzz(); updateSummary(); };
      gr.querySelector(".g-up").onclick = () => { setG(sel.g + 0.1); buzz(); updateSummary(); };
      r.appendChild(gr);
    }
    r.querySelector(".tg").onclick = () => {
      if (sel) spec.strains = spec.strains.filter((s) => s !== sel);
      else { if (spec.strains.length >= 4) return toast(T("scMax4")); spec.strains.push({ id: st.id, g: 0.5 }); }
      buzz(); renderBuilder();
    };
    B.appendChild(r);
  }
}
// плитки вариантов: иконка + цена (без слов); один выбор — role=radio, несколько — aria-pressed.
// Название и описание выбранного — подписью под сеткой (это содержимое, не кнопка)
function optGrid(B, list, isOn, onPick, opt = {}) {
  const grid = el("div", { class: "opts", role: opt.multi ? "group" : "radiogroup", "aria-label": opt.label || "" });
  for (const o of list) {
    const on = isOn(o), nm = o[lang] || o.name;
    const b = ibEl({
      ic: o.ic || "plus", text: `${nm} · ${o.price ? "+" + baht(o.price) : T("scIncl")}`, title: nm,
      cls: "b-tile" + (opt.multi ? " b-toggle" : ""),
      num: o.price ? "+" + nf(o.price) : null, cur: o.price ? "฿" : null,
      attrs: opt.multi ? { "aria-pressed": String(on) } : { role: "radio", "aria-checked": String(on) },
    });
    if (!o.price) b.insertAdjacentHTML("beforeend", `<span class="b-num">${ic("check")}</span>`);
    if (opt.visual) opt.visual(b, o);
    b.onclick = () => { onPick(o); buzz(); renderBuilder(); };
    grid.appendChild(b);
  }
  B.appendChild(grid);
  const sel = list.filter(isOn);
  if (sel.length) B.insertAdjacentHTML("beforeend", `<div class="opt-cap">${sel.map((o) => `<div><b>${o[lang] || o.name}</b>${o.d ? `<span>${tr(o.d)}</span>` : ""}</div>`).join("")}</div>`);
}
function stepMethod(B) {
  head(B, "st1", "st1h");
  optGrid(B, METHODS, (o) => o.id === spec.method, (o) => {
    const wasBlunt = spec.method === "blunt";
    spec.method = o.id;
    if (o.id === "blunt") spec.paper = WRAPS[0].id; else if (wasBlunt) spec.paper = "hemp";
  }, { label: T("steps")[1] });
  if (!isBong()) {
    B.insertAdjacentHTML("beforeend", `<div class="lbl">${T("size")}</div>`);
    const ch = el("div", { class: "b-chips", role: "radiogroup", "aria-label": T("size") });
    for (const s of SIZES) {
      const name = `${lbl("lbl.size", { name: s.name })} · ≤ ${s.cap} ${T("grams")}`;
      const b = ibEl({ ic: s.ic, num: String(s.cap), text: name, title: `${s.name} · ≤ ${s.cap} ${T("grams")}`, cls: "b-chip", attrs: { role: "radio", "aria-checked": String(s.id === spec.size) } });
      b.onclick = () => { spec.size = s.id; spec.sizeAuto = false; buzz(); renderBuilder(); };
      ch.appendChild(b);
    }
    B.appendChild(ch);
    const cur = SIZES.find((x) => x.id === spec.size);
    if (cur) B.insertAdjacentHTML("beforeend", `<div class="opt-cap"><div><b>${cur.name}</b><span>≤ ${cur.cap} ${T("grams")}</span></div></div>`);
  }
  if (spec.method === "spliff") {
    B.insertAdjacentHTML("beforeend", `<div class="lbl">${T("tobacco")}: <b id="tbv">${spec.tobacco}%</b></div>`);
    const inp = el("input", { type: "range", class: "b-range tob", min: "10", max: "70", step: "5", value: spec.tobacco, "data-lbl": "lbl.tobacco", "data-lbl-title": "off", "aria-label": lbl("lbl.tobacco") });
    const pv = () => inp.style.setProperty("--v", (((spec.tobacco - 10) / 60) * 100).toFixed(1) + "%");
    pv();
    inp.oninput = () => { spec.tobacco = +inp.value; $("#tbv").textContent = spec.tobacco + "%"; pv(); updateSummary(); };
    B.appendChild(inp);
  }
}
function stepPaper(B) {
  head(B, "st2", "st2h");
  const list = spec.method === "blunt" ? WRAPS : PAPERS;
  // у бумаг одна иконка на всех — вместо неё образец самой бумаги (текстура как на джойнте)
  optGrid(B, list, (o) => o.id === spec.paper, (o) => (spec.paper = o.id), {
    label: T("steps")[2],
    visual: (b, o) => {
      const sw = el("span", { class: "sw", "aria-hidden": "true" });
      sw.style.backgroundImage = `url(${paperTexture(o).toDataURL()})`;
      if (o.metal) sw.style.boxShadow = "inset 0 0 14px rgba(255,240,180,0.6)";
      b.querySelector(".ic")?.replaceWith(sw);
    },
  });
}
function stepFilter(B) {
  head(B, "st3", "st3h");
  optGrid(B, FILTERS, (o) => o.id === spec.filter, (o) => (spec.filter = o.id), { label: T("steps")[3] });
}
function stepAddons(B) {
  head(B, "st4", "st4h");
  optGrid(B, ADDONS, (o) => spec.addons.includes(o.id), (o) => { spec.addons = spec.addons.includes(o.id) ? spec.addons.filter((x) => x !== o.id) : [...spec.addons, o.id]; }, { multi: true, label: T("steps")[4] });
}
function stepToppings(B) {
  head(B, "st5", "st5h");
  optGrid(B, TOPPINGS, (o) => spec.toppings.includes(o.id), (o) => { spec.toppings = spec.toppings.includes(o.id) ? spec.toppings.filter((x) => x !== o.id) : [...spec.toppings, o.id]; }, { multi: true, label: T("steps")[5] });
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
   ${icList(b.fx.map((e) => [EFFECTS[e].ic, EFFECTS[e][lang]]))}
   <div class="terps" style="margin-top:14px">${b.terp.map(([k, v]) => `<div class="terp"><span>${ic(TERPS[k].ic)}${TERPS[k][lang]}</span><span class="tbar"><i style="width:${v * 100}%;background:${TERPS[k].color}"></i></span></div>`).join("")}</div>`);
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
    scene = createRoll($("#sCv"), snapshot, {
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
  const lv = level(), b = blend(), name = jointName(), p = price(), mg = Math.round(thcMg());
  const lvName = `${T("strength")}: ${T("lvl")[lv]}`;
  $("#sSkip").style.display = "none"; // прячем только когда есть чем заменить
  // главный ряд: поджечь · затяжка · в заказ с ценой; ниже — тихие действия одной сеткой
  // (builder-x.js добавляет в неё «сохранить» и «постер»)
  R.innerHTML = `<div class="name"><small>${ic(LEVELS[lv].ic)}≈${mg} ${T("mgU")} · ${fmtG(fillG())} ${T("grams")}</small>${name}</div>
   <div class="level"><div class="pl" aria-hidden="true">${LEVELS.map((L, i) => `<i class="${i <= lv ? "on" : ""}">${ic(L.ic)}</i>`).join("")}</div><b>${lvName}</b></div>
   ${icList(b.fx.map((e) => [EFFECTS[e].ic, EFFECTS[e][lang]]), "fx-row")}
   <div class="r-actions">
     ${ib({ ic: "light", label: "lbl.light", cls: "b-toggle lg", id: "rLight", pressed: false })}
     ${ib({ ic: "puff", label: "lbl.puff", cls: "b-ghost lg", id: "rPuff", disabled: true })}
     ${ib({ ic: "cart-add", num: nf(p), cur: "฿", label: "lbl.addToOrder", vars: { p: nf(p) }, cls: "b-primary lg r-cart", id: "rCart" })}
   </div>
   <div class="r-tools">
     ${ib({ ic: "edit", label: "lbl.rollEdit", cls: "b-ghost wide", id: "rEdit" })}
     ${ib({ ic: "again", label: "lbl.rollAgain", cls: "b-ghost wide", id: "rAgain" })}
     ${navigator.share ? ib({ ic: "share", label: "lbl.share", cls: "b-ghost wide", id: "rShareN" }) : ""}
     ${ib({ ic: "copy", label: "lbl.copyRecipe", cls: "b-ghost wide", id: "rShare" })}
   </div>`;
  R.classList.add("on");
  requestAnimationFrame(() => scene && scene.resize());
  const lightB = $("#rLight"), puffB = $("#rPuff");
  // поджечь: потом та же кнопка (и тап по сцене) — затяжка
  const light = () => {
    if (!scene) return;
    if (!scene.lit) { scene.light(); setPressed(lightB, true); puffB.disabled = false; litCap(sp); buzz(30); }
    else { scene.doPuff(); buzz(60); }
  };
  lightB.onclick = light;
  puffB.onclick = () => { if (scene && scene.lit) { scene.doPuff(); buzz(60); } };
  $("#sCv").onclick = () => { if ($("#rLight")) light(); };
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
  const recipe = () => `${name}\n` + recapRows().map(([a, c]) => `${a}: ${c}`).join("\n") + `\n${baht(p)} · Stone Shop by GTR`;
  // «скопировано» — только если текст правда в буфере (без разрешения или по http на планшете бара Clipboard API падает)
  $("#rShare").onclick = async () => { toast(T((await copyText(recipe())) ? "copied" : "scCopyFail")); };
  const sn = $("#rShareN");
  if (sn) sn.onclick = async () => {
    try { await navigator.share({ title: name, text: recipe() }); }
    catch (e) { if (!e || e.name !== "AbortError") $("#rShare").click(); }
  };
}
// в буфер: Clipboard API, иначе — скрытое поле + execCommand("copy") (небезопасный контекст, старый WebView)
async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* нет разрешения — пробуем старый путь */ }
  const ta = el("textarea", { readonly: "", "aria-hidden": "true", tabindex: "-1" });
  ta.value = text;
  ta.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none";
  const back = document.activeElement;
  document.body.appendChild(ta);
  let ok = false;
  try { ta.select(); ta.setSelectionRange(0, text.length); ok = document.execCommand("copy"); } catch { ok = false; }
  ta.remove();
  if (back && back.isConnected && typeof back.focus === "function") back.focus({ preventScroll: true });
  return !!ok;
}
// звук (sfx.js) и номер стола (qr.js) встают в шапку и на сцену своими кнопками-подписями (🔊, «Стол 7»).
// Пока они не в системе GTR — приводим их к квадратной иконке; обработчики, aria-pressed и aria-label
// остаются за модулями (sfx.js переписывает textContent при каждом переключении — наблюдатель возвращает иконки)
function shimForeign() {
  for (const b of document.querySelectorAll(".sfx-tg")) {
    if (b.querySelector("svg.ic")) continue;
    b.classList.remove("pill");
    b.classList.add("b", "b-ic", "b-toggle", b.classList.contains("sfx-stage") ? "b-glass" : "b-ghost");
    b.innerHTML = ic("sound-off", "ic-off") + ic("sound-on", "ic-on");
  }
  // порядок в DOM = порядок на экране (и Tab): …столик, язык, звук, корзина — sfx.js ставит звук перед языком
  const st = $("#sfxTop"), lg = $("#lang");
  if (st && lg && lg.nextElementSibling !== st) lg.after(st);
  const q = $(".top .qr-tchip");
  if (q && !q.querySelector("svg.ic")) {
    const n = q.querySelector("b")?.textContent || "";
    q.classList.remove("pill");
    q.classList.add("b", "b-chip", "b-ic-num");
    q.innerHTML = `${ic("table")}<b class="b-num">${esc(n)}</b>`;
    const a = q.getAttribute("aria-label");
    if (a) q.title = a;
  }
}
// подпись рецепта для ключа корзины: одинаковые джойнты складываются в количество
function recipeKey(sp) {
  const o = { m: sp.method, z: sp.size, p: sp.paper, f: sp.filter, t: sp.method === "spliff" ? sp.tobacco : 0, s: sp.strains.map((x) => x.id + ":" + x.g).sort(), a: [...sp.addons].sort(), o: [...sp.toppings].sort() };
  return [...JSON.stringify(o)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);
}

// ——— корзина UI ———
function openCart() {
  const D = $("#drawer");
  const total = cart.reduce((a, c) => a + c.price * c.qty, 0), n = cart.reduce((a, c) => a + c.qty, 0);
  D.innerHTML = `<div class="hd"><h3>${T("cart")}</h3>${n ? `<span class="hd-n">${n}</span>` : ""}<span class="sp"></span>${ib({ ic: "close", label: "lbl.close", cls: "b-ghost", id: "dX" })}</div>
    <div class="items">${cart.length ? "" : `<div class="empty">${ic("empty")}<b>${T("empty")}</b><small>${T("emptyS")}</small></div>`}</div>
    ${cart.length ? `<div class="ft"><div class="tot"><span>${T("total")}</span><b>${nf(total)}<i>฿</i></b></div><label class="b-field is-text tbl-f" title="${esc(T("table"))}">${ic("table")}<input id="tbl" maxlength="40" autocomplete="off" enterkeyhint="done" placeholder="${esc(T("table"))}" aria-label="${esc(T("table"))}"></label>${ib({ ic: "send", num: nf(total), cur: "฿", label: "lbl.placeOrder", cls: "b-primary lg d-send", id: "dOrder" })}</div>` : ""}`;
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
    // количество — один срезанный блок [− N +]; на последней штуке «−» становится «убрать»
    const one = c.qty <= 1, nm = lineName(c);
    row.insertAdjacentHTML("beforeend", `<div><div class="nm">${esc(nm)}</div><div class="sm">${c.sub ? esc(c.sub.slice(0, 90)) + "<br>" : ""}${baht(c.price)}</div></div><div class="qty b-seg" role="group" aria-label="${esc(nm)}">${ib({ ic: one ? "del" : "minus", label: one ? "lbl.lineRemove" : "lbl.qtyMinus", vars: one ? { name: nm } : undefined, attrs: { "data-a": "-" } })}<output>${c.qty}</output>${ib({ ic: "plus", label: "lbl.qtyPlus", attrs: { "data-a": "+" } })}</div>`);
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
  K.innerHTML = `<div class="tk"><div class="mono" style="font-size:11px;letter-spacing:.2em">STONE SHOP · ${T("tkTitle").toUpperCase()}</div><div class="no">#${esc(no)}</div><div style="font-weight:700;overflow-wrap:anywhere">${tbl ? `${ic("table")} <span class="sh-sr">${esc(T("table"))}: </span>${esc(tbl)}` : ""}</div><hr>${o.cart.map((c) => `<div class="ln"><span>${c.qty}× ${esc(lineName(c))}</span><span>${baht(c.price * c.qty)}</span></div>`).join("")}<hr><div class="ln" style="font-weight:800;font-size:16px"><span>${T("total")}</span><span>${baht(total)}</span></div><p style="font-size:13px">${T("tkShow")}</p>${ib({ ic: "check", label: "lbl.ticketDone", cls: "b-primary lg wide tk-x", id: "tkX" })}</div>`;
  K.classList.add("on");
  K.scrollTop = 0;
  $("#tkX").onclick = () => K.classList.remove("on");
}

// ——— запуск ———
function applyLang() {
  document.documentElement.lang = lang;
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
  $("#sX").onclick = () => closeStage();
  // открытые экраны с подписями-содержимым перерисовываем на новом языке (имена кнопок ui.js переводит сам)
  on("lang", () => {
    if ($("#builder").classList.contains("on")) renderBuilder();
    if ($("#sheet").classList.contains("on") && sheetItem) openSheet(sheetItem);
    if ($("#drawer").classList.contains("on")) openCart();
  });
  shimForeign();
  const mo = new MutationObserver(shimForeign);
  for (const n of [$("header.top"), $("#stage")]) if (n) mo.observe(n, { childList: true, subtree: true });
  $("#stage").addEventListener("dblclick", () => scene && !scene.done && scene.skip());
  document.addEventListener("click", (e) => {
    const go = e.target.closest("[data-go]");
    if (go) { if (go.dataset.go === "builder") openBuilder(); else document.getElementById("sec-flower").scrollIntoView({ behavior: smoothB() }); }
    const mc = e.target.closest("[data-macro]"); if (mc) openMacro(strainById(mc.dataset.macro));
    const op = e.target.closest("[data-open]"); if (op) openSheet(strainById(op.dataset.open));
    const cat = e.target.closest("[data-cat]"); if (cat) document.getElementById("sec-" + cat.dataset.cat).scrollIntoView({ behavior: smoothB() });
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
  const fab = $("#fab"), top = $("header.top");
  const onScroll = () => {
    fab.classList.toggle("on", scrollY > innerHeight * 0.7);
    // прокрутили — шапка сплошная (stone.css .top.is-solid): дек и карточки под логотипом не просвечивают
    top.classList.toggle("is-solid", scrollY > 8);
  };
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();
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
