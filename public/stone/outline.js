// Контурные надписи без «каши» внутри букв.
// Unbounded — вариативный шрифт из перекрывающихся контуров (перекладина H поверх стоек,
// чаша P поверх ствола), и -webkit-text-stroke обводит каждый контур отдельно.
// Обводку рисуем SVG-маской: белая обводка минус чёрная заливка (paint-order: stroke) —
// видна только внешняя кромка, внутри прозрачно: фото, градиент, луна — что угодно.
// Сам текст остаётся в DOM прозрачным: вёрстка, перенос, выделение и скринридер как были.
// Без JS работает CSS-запасной вариант (заливка цветом фона + paint-order) — см. stone.css.
// Размер обводки и цвет — из CSS: --ow (толщина видимой кромки), --oc (цвет), --og (свечение).
import { onReady } from "./core.js";

const SEL = ".mega .o, .d-rank, .d-qtile-t em, .dq-per .dq-o";
const NS = "http://www.w3.org/2000/svg";
let uid = 0;

const ro = typeof ResizeObserver === "function" ? new ResizeObserver((ents) => ents.forEach((e) => draw(e.target))) : null;

// текст хоста без нашего svg и пробы (их <text> тоже попадает в textContent)
function textOf(n) {
  let s = "";
  n.childNodes.forEach((c) => { if (c.nodeType === 3) s += c.data; else if (c.nodeType === 1 && !c.matches("svg.otx, .otx-b")) s += c.textContent; });
  return s;
}

function host(n) {
  if (n.classList.contains("otx-on")) return;
  n.classList.add("otx-on");
  ro ? ro.observe(n) : draw(n);
}

function draw(n) {
  if (!n.isConnected) { ro?.unobserve(n); return; }
  const w = n.offsetWidth, h = n.offsetHeight;
  if (!w || !h) return;
  const cs = getComputedStyle(n);
  const fs = parseFloat(cs.fontSize) || 16;
  const ow = parseFloat(cs.getPropertyValue("--ow")) || 2;
  // базовая линия: пустой inline-block стоит нижним краем ровно на ней
  let probe = n.querySelector(":scope > .otx-b");
  if (!probe) { probe = document.createElement("i"); probe.className = "otx-b"; probe.setAttribute("aria-hidden", "true"); n.appendChild(probe); }
  const base = probe.offsetTop;
  const raw = textOf(n);
  const key = [w, h, fs, ow, base, cs.letterSpacing, cs.fontWeight, cs.fontFamily, raw].join("|");
  if (n._otxKey === key && n.querySelector(":scope > svg.otx")) return;
  n._otxKey = key;
  const P = Math.ceil(fs * 0.35 + ow * 2); // запас: глифы вылезают за строку с line-height < 1
  const W = w + P * 2, H = h + P * 2, id = "otx" + ++uid;
  const txt = cs.textTransform === "uppercase" ? raw.toUpperCase() : raw;
  const svg = n.querySelector(":scope > svg.otx") || n.appendChild(document.createElementNS(NS, "svg"));
  svg.setAttribute("class", "otx");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", W); svg.setAttribute("height", H);
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.style.left = svg.style.top = -P + "px";
  const font = `font-family:${cs.fontFamily};font-size:${fs}px;font-weight:${cs.fontWeight};letter-spacing:${cs.letterSpacing};font-kerning:normal`;
  const t = (attrs) => `<text x="${P}" y="${P + base}" style="${font}" ${attrs}>${txt.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c])}</text>`;
  svg.innerHTML = `<defs><mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}">${t(`fill="#000" stroke="#fff" stroke-width="${ow * 2}" stroke-linejoin="round" paint-order="stroke"`)}</mask></defs><rect width="${W}" height="${H}" style="fill:var(--oc,#fff7d6)" mask="url(#${id})"/>`;
}

function scan(root) {
  if (root.nodeType !== 1) return;
  if (root.matches(SEL)) host(root);
  root.querySelectorAll(SEL).forEach(host);
}

onReady(() => {
  scan(document.body);
  // новые узлы — подключаем; у хоста сменили текст (язык, перерисовка) — перерисуем кромку.
  // Свои же правки svg/пробы отсекаются ключом в draw()
  new MutationObserver((recs) => recs.forEach((r) => {
    const t = r.target.nodeType === 1 ? r.target : r.target.parentElement;
    if (t && !t.closest("svg.otx")) { const h = t.closest(".otx-on"); if (h) draw(h); }
    r.addedNodes.forEach(scan);
  })).observe(document.body, { childList: true, subtree: true, characterData: true });
  // шрифт догрузился — метрики другие, перерисуем
  document.fonts?.ready.then(() => document.querySelectorAll(".otx-on").forEach((n) => { n._otxKey = ""; draw(n); }));
});
