// Общее ядро Stone Shop: переводы, хелперы, шина событий.
// Модули фич подключают свои строки через extendLang({ru:{...}, en:{...}})
// и слушают события через on('name', fn) — так им не нужно править app.js.
import { STRAINS } from "./data.js";

// ——— i18n ———
export const L = {
  ru: {
    fab: "Скрутить", builderTitle: "Скрути свой", builderSub: "КОНСТРУКТОР ДЖОЙНТА", reset: "Сброс", skip: "Пропустить ⏭",
    menu: "Меню", roll: "Скрутить джойнт", macro: "🔍 Макро", toJoint: "🌀 В джойнт", add: "В корзину", added: "Добавлено",
    perG: "/г", thc: "ТГК", cbd: "КБД", type: "Тип", indica: "Индика", sativa: "Сатива", hybrid: "Гибрид",
    terps: "Терпены", effects: "Эффект", flavor: "Вкус", weight: "Вес",
    s1k: "KOH PHANGAN · FULL MOON EDITION", s1t: ["Stone", "Shop"], s1l: "Крафтовые шишки острова, коктейли и самый честный конструктор джойнтов на Пангане. Смотри, нюхай глазами, крути.",
    s2k: "СОРТ НЕДЕЛИ", s2l: "Наведи макро-объектив: каждая трихома прорисована. Чем ближе — тем больше деталей.",
    s3k: "ИНТЕРАКТИВ", s3t: ["Скрути", "свой"], s3l: "Выбери сорта, бумагу, фильтр, способ, добавки и топпинги — и смотри, как мы его крутим. Потом можно поджечь 🔥",
    bannerK: "НОВОЕ · КОНСТРУКТОР", bannerT: "Собери джойнт мечты", bannerP: "Микс до 4 сортов, 7 видов бумаги, стеклянные типсы, киф, розин, золото. Реалистичная скрутка в реальном времени.",
    steps: ["Сорта", "Способ", "Бумага", "Фильтр", "Добавки", "Топпинги", "Скрутка"],
    st0: "Выбери сорта", st0h: "До 4 сортов. Двигай ползунок — сколько грамм каждого.",
    st1: "Способ курения", st1h: "От этого зависит форма и размер.", size: "Размер", tobacco: "Табак в сплифе",
    st2: "Бумага", st2h: "Сквозь тонкие видно смесь. Сквозь «стекло» — всё.", wrap: "Обёртка",
    st3: "Фильтр", st3h: "Типс держит форму и холодит дым.",
    st4: "Добавки внутрь", st4h: "Замешаем в смесь. Можно несколько.",
    st5: "Топпинги снаружи", st5h: "Для красоты и силы.",
    st6: "Всё готово", st6h: "Проверь состав и жми «Скрутить».",
    next: "Дальше →", rollIt: "🌀 Скрутить!", needStrain: "Выбери хотя бы один сорт",
    over: "Не влезет в {size} — возьми размер больше", grams: "г", blend: "Смесь",
    ph: { grind: "Гриндер", fill: "Засыпаем", addons: "Добавки", roll: "Крутим", twist: "Закручиваем кончик", toppings: "Топпинги", done: "Готово" },
    phs: { grind: "ПЕРЕМАЛЫВАЕМ ШИШКИ", fill: "РАВНОМЕРНО ПО БУМАГЕ", addons: "ЗАМЕШИВАЕМ ДОБАВКИ", roll: "ПОДВОРАЧИВАЕМ И ЗАКЛЕИВАЕМ", twist: "ТВИСТ + ТРАМБОВКА", toppings: "НАВОДИМ КРАСОТУ", done: "ТАПНИ ПО КОНЧИКУ, ЧТОБЫ ПОДЖЕЧЬ" },
    light: "🔥 Поджечь", puff: "💨 Затяжка", again: "↺ Ещё раз", edit: "✎ Изменить", share: "Скопировать рецепт", copied: "Рецепт скопирован",
    lvl: ["Земля", "Луна", "Марс", "Сатурн", "Другая галактика"], strength: "Уровень улёта",
    cart: "Заказ", empty: "Пока пусто", emptyS: "Добавь что-нибудь из меню", total: "Итого", table: "Номер столика или имя", order: "Оформить заказ",
    tkTitle: "Ваш заказ", tkShow: "Покажите номер бармену — принесём к столику.", tkClose: "Готово",
    jointNm: "Джойнт", mixOf: "микс", lamps: { studio: "Студия", uv: "UV Full Moon", sun: "Солнце" },
    help: "Щипок или колёсико — зум · тяни — двигай · двойной тап — ×4", tri: ["прозрачные", "мутные", "янтарные"],
    foot: "Stone Shop by GTR · Haad Rin, Koh Phangan · 20+ · Курение вредит вашему здоровью. Не садитесь за руль байка после.",
    cartAddJ: "Джойнт в корзине", fromG: "от",
    community: "Что говорят смокеры", reviews: "отзывов", feel: "Чувствуют", neg: "Побочки", refNote: "отзывы по родительской линии", medTHC: "медиана ТГК в мире", ourTHC: "наша партия",
  },
  en: {
    fab: "Roll one", builderTitle: "Roll your own", builderSub: "JOINT BUILDER", reset: "Reset", skip: "Skip ⏭",
    menu: "Menu", roll: "Roll a joint", macro: "🔍 Macro", toJoint: "🌀 Into a joint", add: "Add to order", added: "Added",
    perG: "/g", thc: "THC", cbd: "CBD", type: "Type", indica: "Indica", sativa: "Sativa", hybrid: "Hybrid",
    terps: "Terpenes", effects: "Effects", flavor: "Flavor", weight: "Weight",
    s1k: "KOH PHANGAN · FULL MOON EDITION", s1t: ["Stone", "Shop"], s1l: "Island craft flower, cocktails and the most honest joint builder on Phangan. Look closer, smell with your eyes, roll.",
    s2k: "STRAIN OF THE WEEK", s2l: "Point the macro lens: every trichome is drawn. The closer you get, the more detail appears.",
    s3k: "INTERACTIVE", s3t: ["Roll", "your own"], s3l: "Pick strains, paper, filter, method, add-ins and toppings — then watch us roll it. Then light it up 🔥",
    bannerK: "NEW · BUILDER", bannerT: "Build your dream joint", bannerP: "Mix up to 4 strains, 7 papers, glass tips, kief, rosin, gold. Realistic real-time rolling.",
    steps: ["Strains", "Method", "Paper", "Filter", "Add-ins", "Toppings", "Roll"],
    st0: "Pick strains", st0h: "Up to 4. Slide to set grams of each.",
    st1: "How you smoke", st1h: "Sets the shape and size.", size: "Size", tobacco: "Tobacco in spliff",
    st2: "Paper", st2h: "Thin papers show the mix. Clear ones show everything.", wrap: "Wrap",
    st3: "Filter", st3h: "A tip holds the shape and cools the smoke.",
    st4: "Add-ins", st4h: "Mixed inside. Pick as many as you like.",
    st5: "Toppings", st5h: "For looks and power.",
    st6: "All set", st6h: "Check the recipe and hit Roll.",
    next: "Next →", rollIt: "🌀 Roll it!", needStrain: "Pick at least one strain",
    over: "Won't fit in {size} — pick a bigger size", grams: "g", blend: "Blend",
    ph: { grind: "Grinding", fill: "Filling", addons: "Add-ins", roll: "Rolling", twist: "Twisting the tip", toppings: "Toppings", done: "Done" },
    phs: { grind: "BREAKING DOWN THE BUDS", fill: "SPREAD EVENLY", addons: "MIXING IN EXTRAS", roll: "TUCK, ROLL, LICK", twist: "TWIST + PACK", toppings: "MAKING IT PRETTY", done: "TAP THE TIP TO LIGHT IT" },
    light: "🔥 Light it", puff: "💨 Puff", again: "↺ Again", edit: "✎ Edit", share: "Copy recipe", copied: "Recipe copied",
    lvl: ["Earth", "Moon", "Mars", "Saturn", "Another galaxy"], strength: "Altitude",
    cart: "Order", empty: "Nothing yet", emptyS: "Add something from the menu", total: "Total", table: "Table number or name", order: "Place order",
    tkTitle: "Your order", tkShow: "Show this number at the bar — we’ll bring it to your table.", tkClose: "Done",
    jointNm: "Joint", mixOf: "mix", lamps: { studio: "Studio", uv: "UV Full Moon", sun: "Sunlight" },
    help: "Pinch or wheel to zoom · drag to move · double-tap ×4", tri: ["clear", "cloudy", "amber"],
    foot: "Stone Shop by GTR · Haad Rin, Koh Phangan · 20+ · Smoking harms your health. Don’t ride a scooter after.",
    cartAddJ: "Joint added", fromG: "from",
    community: "What smokers say", reviews: "reviews", feel: "They feel", neg: "Side effects", refNote: "reviews for the parent line", medTHC: "worldwide median THC", ourTHC: "our batch",
  },
};
export let lang = localStorage.getItem("stone.lang") || ((navigator.language || "ru").startsWith("ru") ? "ru" : "en");
export const T = (k) => L[lang][k] ?? L.ru[k] ?? k;
export const tr = (o) => (o && typeof o === "object" ? o[lang] ?? o.ru : o);
export const $ = (s, r = document) => r.querySelector(s);
export const el = (tag, attrs = {}, html = "") => { const e = document.createElement(tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (html) e.innerHTML = html; return e; };
export const baht = (n) => `${Math.round(n).toLocaleString("en-US")} ฿`;
export const strainById = (id) => STRAINS.find((s) => s.id === id);
export const buzz = (ms = 8) => navigator.vibrate && navigator.vibrate(ms);
export const fmtG = (g) => (Math.round(g * 10) / 10).toString();

export function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("on");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("on"), 1800);
}

export function setLang(l) {
  lang = l;
  localStorage.setItem("stone.lang", l);
  emit("lang", l);
}
export function extendLang(dict) {
  for (const k of Object.keys(dict)) Object.assign(L[k] || (L[k] = {}), dict[k]);
}

// Шина событий: "lang", "menu:rendered", "sheet:open", "cart:changed", "order:placed", "roll:phase", "roll:done", "builder:open" …
const bus = new Map();
export function on(name, fn) { (bus.get(name) || bus.set(name, new Set()).get(name)).add(fn); return () => bus.get(name).delete(fn); }
export function emit(name, data) { for (const fn of bus.get(name) || []) { try { fn(data); } catch (e) { console.error(e); } } }

// Реестр функций приложения: app.js кладёт сюда openSheet, openBuilder, addToCart, …
export const api = {};
let isReady = false;
export function onReady(fn) { if (isReady) fn(); else on("ready", fn); }
export function markReady() { isReady = true; emit("ready"); }
