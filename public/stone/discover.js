// Поиск и подбор в меню Stone Shop:
//  • мгновенный нечёткий поиск по всему меню (RU+EN, опечатки, раскладка);
//  • фильтры шишек (тип, эффект, ТГК, цена), сортировка и FLIP-перестройка сетки;
//  • «Хиты недели» по оценкам смокеров, плитка и квиз «Подбери под настроение»;
//  • сравнение до 3 сортов: лоток внизу и шторка с терпеновым радаром;
//  • SOLD OUT: у позиции stock:false — серая карточка, штамп, покупка выключена.
// Встраивается через шину (menu:rendered — заново после смены языка), app.js не трогает.
// Отладка: ?soldout=gelato-41,c-mojito — пометить позиции как закончившиеся.
import { STRAINS, PRODUCTS, CATS, TERPS, EFFECTS, COMMUNITY, FEEL, QUIZ, QUICK, TYPE_IC } from "./data.js";
import { lang, T, tr, $, el, baht, buzz, toast, extendLang, on, onReady, api, readJSON } from "./core.js";
import { ic, ib, lbl, setLabel, setPressed, setBadge, setNum } from "./ui.js";
import { budThumb } from "./bud.js";
import { productArt } from "./art.js";

// Кнопки — только иконки (ui.js ib()): название действия живёт в aria-label + title (lbl.*),
// слова — в заголовках и подписях рядом, не внутри кнопок и чипов.
extendLang({
  ru: {
    dSearchPh: "Сорт, вкус, эффект, терпен…", dQuick: "Быстрый поиск", dRecent: "Недавние",
    dFound: ["находка", "находки", "находок"], dLayout: "Показали по «{q}» — раскладка",
    dNone: ["Пусто, как Хаад Рин в 7 утра после Full Moon.", "Ничего. Даже под макро-объективом.", "Такого нет даже в заначке у бармена.", "Мимо. Попробуй другой вайб."],
    dNoneS: "Попробуй: манго, сон, лимонен, коктейль", dHint: "Ищем по названию, вкусу, эффекту, терпенам и описанию — на русском и английском.",
    dIn: { name: "Название", alias: "Название", type: "Тип", cat: "Раздел", fx: "Эффект", terp: "Терпен", terpn: "Терпен", flavor: "Вкус", comm: "Смокеры", origin: "Генетика", desc: "Описание" },
    dShown: "{n} из {t}", dPrice: "Цена за грамм",
    dEmptyT: ["Таких шишек нет. Пока.", "Слишком строгий фейс-контроль.", "Даже Thai Stick сюда не прошёл."], dEmptyS: "Убери пару фильтров — и всё найдётся.",
    dHitsK: "НЕДЕЛЯ {w} · ПО ОЦЕНКАМ СМОКЕРОВ", dHitsT: "Хиты недели", dRev: "отз.",
    dQK: "4 ВОПРОСА · 20 СЕКУНД", dQT: ["Подбери под", "настроение"], dQP: "Скажи, какой вайб, — подберём три сорта, напиток к ним и сразу скрутим.",
    dCmpMax: "Максимум 3 сорта — убери один", dCmpMore: "Добавь ещё один сорт",
    dCmpT: "Сравнение", dCmpRadar: "Терпеновый профиль", dCmpPot: "ТГК / КБД", dCmpFx: "Эффекты", dCmpComm: "Смокеры", dCmpPrice: "Цена за грамм",
    dCmpFl: "Вкус", dCmpBest: "Выгоднее всех", dCmpTop: "Сильнее всех",
    dSoldNote: "Эта банка закончилась — спроси бармена, когда завезут новую партию.", dSoldToast: "Закончилось — скоро завезём",
    // имена кнопок и групп этого модуля (aria-label + title)
    "lbl.dSearchKey": "Поиск ( / )", "lbl.dType": "Тип", "lbl.dFx": "Эффекты", "lbl.dSort": "Сортировка",
    // чип эффекта: «{name}: {n} сорт/сорта/сортов» — ключ выбирает fxKey(n), он верен для обоих языков
    "lbl.dFx1": "{name}: {n} сорт", "lbl.dFx21": "{name}: {n} сорт", "lbl.dFx2": "{name}: {n} сорта", "lbl.dFx5": "{name}: {n} сортов",
    "lbl.dFxShared": "{name} — общий эффект",
    "lbl.dSrtRatingA": "По рейтингу: лучшие сначала", "lbl.dSrtRatingD": "По рейтингу: с конца списка",
    "lbl.dSrtThcA": "По ТГК: сильные сначала", "lbl.dSrtThcD": "По ТГК: мягкие сначала",
    "lbl.dSrtPriceA": "По цене: дешёвые сначала", "lbl.dSrtPriceD": "По цене: дорогие сначала",
    "lbl.dSrtNameA": "По алфавиту: А–Я", "lbl.dSrtNameD": "По алфавиту: Я–А",
    "lbl.dAdd1g": "{name}: 1 г в заказ за {p} ฿", "lbl.dRating": "Рейтинг {r} из 5",
    "lbl.dCmpOpenN": "Сравнить сорта: {n} из 3",
    "lbl.dQuizGo": "Начать квиз «Подбери под настроение»", "lbl.dAddItem": "В заказ: {name} за {p} ฿", "lbl.dAdded": "В заказе: {name}",
  },
  en: {
    dSearchPh: "Strain, flavor, effect, terpene…", dQuick: "Quick search", dRecent: "Recent",
    dFound: ["result", "results", "results"], dLayout: "Showing «{q}» — keyboard layout fixed",
    dNone: ["Emptier than Haad Rin at 7am after Full Moon.", "Nothing. Not even under the macro lens.", "Not even in the bartender’s stash.", "Missed. Try another vibe."],
    dNoneS: "Try: mango, sleep, limonene, cocktail", dHint: "We search names, flavors, effects, terpenes and descriptions — in English and Russian.",
    dIn: { name: "Name", alias: "Name", type: "Type", cat: "Section", fx: "Effect", terp: "Terpene", terpn: "Terpene", flavor: "Flavor", comm: "Smokers", origin: "Genetics", desc: "Description" },
    dShown: "{n} of {t}", dPrice: "Price per gram",
    dEmptyT: ["No buds like that. Yet.", "Door policy too strict.", "Even Thai Stick didn’t get in."], dEmptyS: "Drop a filter or two and it’ll show up.",
    dHitsK: "WEEK {w} · RATED BY SMOKERS", dHitsT: "Hits of the week", dRev: "rev.",
    dQK: "4 QUESTIONS · 20 SECONDS", dQT: ["Match my", "mood"], dQP: "Tell us the vibe — we’ll pick three strains, a drink to go with them, and roll it right away.",
    dCmpMax: "Max 3 strains — remove one first", dCmpMore: "Add one more strain",
    dCmpT: "Compare", dCmpRadar: "Terpene profile", dCmpPot: "THC / CBD", dCmpFx: "Effects", dCmpComm: "Smokers", dCmpPrice: "Price per gram",
    dCmpFl: "Flavor", dCmpBest: "Best deal", dCmpTop: "Strongest",
    dSoldNote: "This jar is empty — ask the bartender when the next batch lands.", dSoldToast: "Sold out — more coming soon",
    "lbl.dSearchKey": "Search ( / )", "lbl.dType": "Type", "lbl.dFx": "Effects", "lbl.dSort": "Sorting",
    "lbl.dFx1": "{name}: {n} strain", "lbl.dFx21": "{name}: {n} strains", "lbl.dFx2": "{name}: {n} strains", "lbl.dFx5": "{name}: {n} strains",
    "lbl.dFxShared": "{name} — shared effect",
    "lbl.dSrtRatingA": "By rating: best first", "lbl.dSrtRatingD": "By rating: lowest first",
    "lbl.dSrtThcA": "By THC: strongest first", "lbl.dSrtThcD": "By THC: mildest first",
    "lbl.dSrtPriceA": "By price: cheapest first", "lbl.dSrtPriceD": "By price: priciest first",
    "lbl.dSrtNameA": "Alphabetical: A–Z", "lbl.dSrtNameD": "Alphabetical: Z–A",
    "lbl.dAdd1g": "{name}: add 1 g for {p} ฿", "lbl.dRating": "Rated {r} out of 5",
    "lbl.dCmpOpenN": "Compare strains: {n} of 3",
    "lbl.dQuizGo": "Start the “Match my mood” quiz", "lbl.dAddItem": "Add to order: {name} for {p} ฿", "lbl.dAdded": "In your order: {name}",
  },
});
// квиз: свои тексты (вопросы, персоны, советы) — отдельно, чтобы не путать с подписями меню
extendLang({
  ru: {
    dq: {
      swipe: "свайпай или жми", match: "мэтч", yourMatch: "ТВОЙ МЭТЧ", drink: "Напиток к нему", added: "В заказе: {n}",
      edT: "А если съесть", drT: "Без дыма — что выпить", strT: "Сорта под твой вайб", alt: "Сорта, если захочется",
      first: "Первый раз? Пара затяжек — и подожди 10 минут. Вода рядом, бармен тоже.", edible: "Съедобное накрывает через 45–90 минут — не добавляй раньше времени.",
      nonalc: "Новичкам — без алкоголя: так мягче и предсказуемее.",
      thcSoft: "ТГК {t}% — мягко", thcMid: "ТГК {t}% — в самый раз", thcHard: "ТГК {t}% — мощно",
      qs: [
        { k: "ВОПРОС 01 · ВАЙБ", t: ["Какой", "сегодня", "вайб?"], o: { party: ["Вечеринка", "басы до рассвета"], sunset: ["Закат", "песок и оранжевое небо"], creative: ["Креатив", "идеи, музыка, рисовать"], sleep: ["Сон", "гамак и шум волн"], social: ["Компания", "болтать и смеяться"] } },
        { k: "ВОПРОС 02 · ОПЫТ", t: ["Как часто", "куришь?"], o: { first: ["Первый раз", "или очень давно"], regular: ["Иногда", "пару раз в месяц"], heavy: ["Бывалый", "толерантность высокая"] } },
        { k: "ВОПРОС 03 · ВРЕМЯ", t: ["Когда", "зажигаем?"], o: { day: ["Днём", "пляж, солнце, дела"], evening: ["Вечером", "закат и ужин"], night: ["Ночью", "Full Moon и звёзды"] } },
        { k: "ВОПРОС 04 · ФОРМАТ", t: ["Как", "будешь?"], o: { joint: ["Джойнт", "классика в конусе"], spliff: ["Сплиф", "с табаком, мягче"], bong: ["Бонг", "быстро и плотно"], edible: ["Съесть", "брауни или мармелад"], drink: ["Просто напиток", "сегодня без дыма"] } },
      ],
      persona: {
        party: ["Ночной", "рейвер", "Ты здесь ради басов и рассвета. Вот что держит в ритме до утра."],
        partyDay: ["Пляжный", "рейвер", "Солнце, колонка и босиком по песку. Энергия без тяжести."],
        sunset: ["Ловец", "закатов", "Песок, оранжевое небо и никуда не надо. Мягкий подъём и тёплое тело."],
        creative: ["Островной", "художник", "Идеи приходят волнами. Ясная голова, цвета ярче, мысли быстрее."],
        sleep: ["Мастер", "гамака", "Шум волн, гамак и ноль планов. Тело тает, голова выключается."],
        social: ["Душа", "компании", "Смех, разговоры до утра и новые друзья. Болтливо и весело."],
      },
    },
  },
  en: {
    dq: {
      swipe: "swipe or tap", match: "match", yourMatch: "YOUR MATCH", drink: "Drink pairing", added: "Added: {n}",
      edT: "Rather eat it", drT: "No smoke — what to sip", strT: "Strains for your vibe", alt: "Strains, if you change your mind",
      first: "First time? Two puffs, then wait 10 minutes. Water’s close, so is the bartender.", edible: "Edibles kick in after 45–90 minutes — don’t double up early.",
      nonalc: "First-timers go alcohol-free: smoother and more predictable.",
      thcSoft: "THC {t}% — gentle", thcMid: "THC {t}% — just right", thcHard: "THC {t}% — heavy",
      qs: [
        { k: "QUESTION 01 · VIBE", t: ["What’s", "the", "vibe?"], o: { party: ["Party", "bass till sunrise"], sunset: ["Sunset", "sand and orange sky"], creative: ["Creative", "ideas, music, art"], sleep: ["Sleep", "hammock and waves"], social: ["Social", "talk and laugh"] } },
        { k: "QUESTION 02 · EXPERIENCE", t: ["How often", "do you smoke?"], o: { first: ["First time", "or it’s been ages"], regular: ["Now & then", "a few times a month"], heavy: ["Seasoned", "high tolerance"] } },
        { k: "QUESTION 03 · TIME", t: ["When are", "we lighting?"], o: { day: ["Daytime", "beach, sun, errands"], evening: ["Evening", "sunset and dinner"], night: ["Night", "Full Moon and stars"] } },
        { k: "QUESTION 04 · FORMAT", t: ["How do", "you take it?"], o: { joint: ["Joint", "classic cone"], spliff: ["Spliff", "with tobacco, smoother"], bong: ["Bong", "fast and dense"], edible: ["Edible", "brownie or gummies"], drink: ["Just a drink", "no smoke today"] } },
      ],
      persona: {
        party: ["Night", "raver", "You’re here for the bass and the sunrise. These keep you moving till morning."],
        partyDay: ["Beach", "raver", "Sun, a speaker and bare feet in the sand. Energy without the weight."],
        sunset: ["Sunset", "chaser", "Sand, an orange sky and nowhere to be. Soft lift, warm body."],
        creative: ["Island", "artist", "Ideas come in waves. Clear head, brighter colors, faster thoughts."],
        sleep: ["Hammock", "master", "Waves, a hammock and zero plans. Body melts, mind switches off."],
        social: ["Life of", "the party", "Laughs, talks till dawn and new friends. Chatty and giggly."],
      },
    },
  },
});

// ——— общее ———
const ALL = [...STRAINS, ...PRODUCTS];
const byId = (id) => ALL.find((x) => x.id === id);
const sold = (it) => !!it && it.stock === false;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const fmt = (s, o) => String(s).replace(/\{(\w+)\}/g, (_, k) => o[k] ?? "");
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const plural = (n, f) => (lang === "ru" ? f[n % 10 === 1 && n % 100 !== 11 ? 0 : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 1 : 2] : f[n === 1 ? 0 : 1]);
const kfmt = (n) => (n >= 1000 ? (n / 1000).toFixed(1) + "k" : String(n));
const catOf = (it) => (it.bud ? "flower" : it.cat);
const DQ = () => T("dq");
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

// ?soldout=a,b — отладочная пометка «закончилось»
new URLSearchParams(location.search).get("soldout")?.split(",").forEach((id) => { const it = byId(id.trim()); if (it) it.stock = false; });

// неоновый ореол как у карточек меню
const glowOf = (it) => {
  if (it.bud) return { indica: "rgba(255,90,78,0.26)", sativa: "rgba(245,184,61,0.22)" }[it.type] || "rgba(217,219,224,0.18)";
  return { drinks: "rgba(255,178,46,0.28)", cocktails: "rgba(229,35,27,0.3)", hash: "rgba(200,140,60,0.28)", edibles: "rgba(255,122,26,0.25)", prerolls: "rgba(255,52,39,0.22)" }[it.cat] || "rgba(229,35,27,0.15)";
};
// миниатюра: фото или готовая (кешированная) отрисовка из bud.js / art.js
function thumb(it, px = 56) {
  if (it.photo) return el("img", { src: it.photo, alt: "", loading: "lazy", decoding: "async", draggable: "false" });
  if (api.lazyThumb) return api.lazyThumb(it, px); // thumbs.js: заглушка → рендер у экрана в простое
  const src = it.bud ? budThumb(it, 360) : productArt(it, 360);
  const n = Math.min(src.width, Math.round(px * Math.min(2, devicePixelRatio || 1)));
  const c = el("canvas"); c.width = c.height = n;
  const g = c.getContext("2d"); g.imageSmoothingQuality = "high";
  g.drawImage(src, 0, 0, n, n);
  return c;
}
const stamp = () => `<span class="d-stamp" aria-hidden="true"><b>SOLD OUT</b></span>`;
// звёзды рейтинга из спрайта: целые, половинка, пустые (янтарь — в CSS)
function starsHTML(r) {
  const full = Math.floor(r + 0.25), half = r - full >= 0.25 && r - full < 0.75 ? 1 : 0;
  const ids = [...Array(5)].map((_, i) => (i < full ? "star" : i === full && half ? "star-half" : "star-outline"));
  return `<span class="d-stars" role="img" aria-label="${esc(lbl("dRating", { r: r.toFixed(1) }))}">${ids.map((id) => ic(id)).join("")}</span>`;
}
// плашка-иконка без слов: имя — в aria-label и title, на тач — долгое нажатие (data-tip)
const plaque = (icon, name, cls = "") => `<span class="d-ip${cls ? " " + cls : ""}" role="img" aria-label="${esc(name)}" title="${esc(name)}" data-tip="${esc(name)}">${ic(icon)}</span>`;
// тип сорта — иконка, как плашка типа на карточке меню (app.js fact): имя типа в подсказке, слов нет
const typeIc = (s, cls = "") => `<span class="fact d-type t-${s.type}${cls ? " " + cls : ""}" role="img" aria-label="${esc(T(s.type))}" title="${esc(T(s.type))}" data-tip>${ic(TYPE_IC[s.type])}</span>`;
// ключ подписи чипа эффекта по числу сортов: 1 → «сорт / strain», 21, 31… → «сорт / strains»,
// 2–4 → «сорта / strains», иначе «сортов / strains». Ключ зависит только от числа, поэтому
// подпись верна и после смены языка (relabel берёт тот же ключ)
const fxKey = (n) => (n % 10 === 1 && n % 100 !== 11 ? (n === 1 ? "dFx1" : "dFx21") : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? "dFx2" : "dFx5");
// ib() внутри <button class="card"> нельзя (кнопка в кнопке) — тот же вид на span role=button
const asSpan = (html) => html.replace(/^<button type="button"/, '<span role="button" tabindex="0"').replace(/<\/button>$/, "</span>");

// эффекты сорта: свои + из отзывов (по-разному названные — приводим к EFFECTS)
const FEEL2FX = { talkative: "social", uplifted: "happy" };
function fxWeights(s) {
  const w = {};
  s.effects.forEach((e, i) => (w[e] = [1, 0.85, 0.7, 0.55][i] ?? 0.5));
  for (const f of COMMUNITY[s.id]?.feel || []) {
    const e = EFFECTS[f] ? f : FEEL2FX[f];
    if (e) w[e] = w[e] ? Math.min(1.15, w[e] + 0.15) : 0.45;
  }
  return w;
}
const fxSet = (s) => new Set(Object.keys(fxWeights(s)));
const rating = (s) => COMMUNITY[s.id]?.rating ?? 0;
const reviews = (s) => COMMUNITY[s.id]?.reviews ?? 0;
const byRating = (a, b) => rating(b) - rating(a) || reviews(b) - reviews(a);
const week = () => { const d = new Date(), t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7)); return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7); };

// html-блокировка прокрутки: app.js снимает body.lock, когда закрывает свою шторку
function syncLock() { document.documentElement.classList.toggle("d-lock", !!document.querySelector(".d-sp.on, .dq.on, .d-cs.on")); }

/* ════════════════ ПОИСК ════════════════ */
// нормализация с сохранением длины — позиции совпадений = позиции в исходной строке
const ACC = { à: "a", á: "a", â: "a", ä: "a", ã: "a", å: "a", ç: "c", è: "e", é: "e", ê: "e", ë: "e", ì: "i", í: "i", î: "i", ï: "i", ñ: "n", ò: "o", ó: "o", ô: "o", ö: "o", ù: "u", ú: "u", û: "u", ü: "u", ё: "е", "’": "'" };
const norm = (s) => String(s ?? "").toLowerCase().replace(/\S/g, (c) => ACC[c] || (/[a-zа-я0-9#]/.test(c) ? c : " "));
const tokens = (q) => norm(q).split(/\s+/).filter(Boolean);
// латиница → кириллица (грубо, для «пина колада», «мохито»; опечатки добирает нечёткость)
const LAT = [["sh", "ш"], ["ch", "ч"], ["zh", "ж"], ["kh", "х"], ["ts", "ц"], ["yu", "ю"], ["ya", "я"], ["oo", "у"], ["ee", "и"], ["ea", "и"], ["th", "т"], ["ph", "ф"], ["ck", "к"], ["qu", "кв"], ["j", "дж"], ["x", "кс"], ["a", "а"], ["b", "б"], ["c", "к"], ["d", "д"], ["e", "е"], ["f", "ф"], ["g", "г"], ["h", "х"], ["i", "и"], ["k", "к"], ["l", "л"], ["m", "м"], ["n", "н"], ["o", "о"], ["p", "п"], ["q", "к"], ["r", "р"], ["s", "с"], ["t", "т"], ["u", "у"], ["v", "в"], ["w", "в"], ["y", "й"], ["z", "з"]];
const toCyr = (s) => { let r = norm(s); for (const [a, b] of LAT) r = r.split(a).join(b); return r; };
// как названия звучат по-русски
const ALIAS = {
  "thai-stick": "тай стик тайская палочка", "gelato-41": "джелато желато", zkittlez: "скитлз скиттлс", "og-kush": "оджи куш ог куш", "purple-punch": "пёрпл панч перпл панч",
  "super-lemon-haze": "супер лемон хейз лимон хейз", "wedding-cake": "веддинг кейк свадебный торт", "blue-dream": "блю дрим блу дрим", "phangan-mango": "панган манго", "gorilla-glue": "горилла глю гг4 клей",
  "northern-lights": "нозерн лайтс северное сияние", runtz: "рантц ранц", "banana-kush": "банана куш", "blackberry-kush": "блэкберри куш ежевика", "white-widow-x-og-kush": "уайт видоу белая вдова",
  "c-mojito": "мохито", "c-pina": "пина колада", "c-bucket": "ведро бакет", "c-mule": "мул", "c-sunrise": "санрайз", "c-margarita": "маргарита", "c-cbdtini": "эспрессо мартини", "c-chang": "чанг пиво beer",
  "d-thaitea": "тайский чай", "d-coco": "кокос coconut", "d-mango": "смузи", "d-cbd": "лимонад", "d-butterfly": "анчан баттерфляй", "d-kombucha": "комбуча чайный гриб",
  "e-brownie": "брауни космический", "e-gummy": "мармелад мармеладки", "e-cookie": "печенье кокосовое", "h-morocco": "марокканский гашиш", "h-bubble": "айс-о-лятор бабл хаш", "h-kief": "киф",
  "a-raw": "бумажки бумага", "a-grinder": "гриндер мельница", "a-lighter": "зажигалка клиппер", "a-tray": "поднос трей", "t-gv": "голден виргиния", "t-drum": "драм",
  "a-bong-beaker": "бонг бикер водник bong", "a-bong-ice": "бонг айс лёд водник bong ice", "a-bong-perc": "бонг перколятор дабл перк водник bong perc",
};
const CAT_SYN = {
  flower: "шишки бошки трава ганджа weed bud flower", prerolls: "косяк джойнт готовый preroll joint ready", hash: "гашиш гаш розин экстракт концентрат hash rosin dab",
  edibles: "съесть еда сладкое edible eat sweets food", drinks: "напиток безалкогольный попить drink soft", cocktails: "коктейль алкоголь бар cocktail alcohol booze",
  tobacco: "табак курить tobacco smoke", gear: "аксессуары gear",
};
// поле: k — вид, w — вес; parts — куски { t: что ищем, show: что показать (ru/en), m: множитель веса }
const L_TYPE = { indica: "индика", sativa: "сатива", hybrid: "гибрид" };
const P = (t, show = t, m = 1) => ({ t, show, m });
function fieldsOf(it) {
  const F = [["name", 100, [P(it.name)]], ["alias", 85, [P((ALIAS[it.id] || "") + " " + toCyr(it.name), it.name)]]];
  const cat = CATS.find((c) => c.id === catOf(it));
  if (cat) F.push(["cat", 50, [P(`${cat.ru} ${cat.en} ${CAT_SYN[cat.id] || ""}`, { ru: cat.ru, en: cat.en })]]);
  if (it.bud) {
    const c = COMMUNITY[it.id];
    F.push(["type", 62, [P(`${it.type} ${L_TYPE[it.type]}`, { ru: L_TYPE[it.type], en: it.type })]]);
    // сила эффекта/терпена влияет на место в выдаче
    F.push(["fx", 52, Object.entries(fxWeights(it)).map(([e, w]) => P(`${EFFECTS[e].ru} ${EFFECTS[e].en}`, { ru: `${EFFECTS[e].e} ${EFFECTS[e].ru}`, en: `${EFFECTS[e].e} ${EFFECTS[e].en}` }, 0.55 + 0.45 * Math.min(1, w)))]);
    // терпен по имени — весомо; по его общей заметке («манго» у мирцена) — слабо: вкус сорта важнее
    const tShow = (k, v) => ({ ru: `${TERPS[k].ru} ${Math.round(v * 100)}% — ${TERPS[k].note.ru}`, en: `${TERPS[k].en} ${Math.round(v * 100)}% — ${TERPS[k].note.en}` });
    F.push(["terp", 44, Object.entries(it.terps).map(([k, v]) => P(`${TERPS[k].ru} ${TERPS[k].en}`, tShow(k, v), 0.5 + 0.5 * v))]);
    F.push(["terpn", 10, Object.entries(it.terps).map(([k, v]) => P(`${TERPS[k].note.ru} ${TERPS[k].note.en}`, tShow(k, v), 0.5 + 0.5 * v))]);
    F.push(["flavor", 46, [P(it.flavor.ru), P(it.flavor.en)]]);
    if (c) F.push(["comm", 30, [P(c.flav.ru), P(c.flav.en), ...c.feel.concat(c.neg).map((k) => P(FEEL[k].join(" "), { ru: FEEL[k][0], en: FEEL[k][1] }))]]);
    F.push(["origin", 26, [P(it.origin.ru), ...(c ? [P(c.lineage.en, c.lineage)] : [])]]);
  }
  if (it.desc) F.push(["desc", 14, [P(it.desc.ru), P(it.desc.en)]]);
  return F.map(([k, w, parts]) => ({ k, w, parts: parts.map((p) => ({ ...p, n: norm(p.t), words: [...new Set(norm(p.t).split(/\s+/).filter((x) => x.length >= 3))] })) }));
}
let INDEX = null;
const index = () => (INDEX ||= ALL.map((it) => ({ it, f: fieldsOf(it) })));

function lev(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}
const maxTypo = (tok) => (tok.length >= 7 ? 2 : 1);
const near = (tok, w) => w.length >= tok.length - 1 && (lev(tok, w.slice(0, tok.length), maxTypo(tok)) <= maxTypo(tok) || lev(tok, w, maxTypo(tok)) <= maxTypo(tok));
// токен против поля: точное вхождение (начало слова — дороже) или опечатка в префиксе слова
function hit(tok, f) {
  let top = null;
  for (const p of f.parts) {
    const i = p.n.indexOf(tok);
    let s = 0, fuzzy = false;
    if (i >= 0) s = f.w * p.m * (i === 0 || p.n[i - 1] === " " ? 1 : 0.7);
    else if (tok.length >= 4 && p.words.some((w) => near(tok, w))) { s = f.w * p.m * 0.5; fuzzy = true; }
    if (s && (!top || s > top.s)) top = { s, p, f, tok, fuzzy };
  }
  return top;
}
function search(q) {
  const toks = tokens(q);
  if (!toks.length) return [];
  const out = [];
  for (const row of index()) {
    let score = 0, best = null, weak = true;
    for (const tok of toks) {
      let top = null;
      for (const f of row.f) { const h = hit(tok, f); if (h && (!top || h.s > top.s)) top = h; }
      if (!top) { score = -1; break; }
      score += top.s;
      if (top.f.k !== "terpn") weak = false;
      // для подписи: совпадение в названии важнее, иначе — самое весомое
      if (!best || (best.f.k !== "name" && (top.f.k === "name" || top.s > best.s))) best = top;
    }
    if (score > 0) out.push({ it: row.it, score: score + (sold(row.it) ? -40 : 0) + rating(row.it) * 2, best, weak });
  }
  // нашлось по вкусу/имени/описанию — совпадения только по заметке терпена не показываем (иначе «манго» = 15 сортов)
  const strong = out.filter((r) => !r.weak);
  return (strong.length ? strong : out).sort((a, b) => b.score - a.score);
}
// раскладка: «vfyuj» → «манго», «ьфтпщ» → «mango»
const EN = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`", RU = "йцукенгшщзхъфывапролджэячсмитьбюё";
const swapLayout = (q) => [...q.toLowerCase()].map((c) => { const i = EN.indexOf(c); if (i >= 0) return RU[i]; const j = RU.indexOf(c); return j >= 0 ? EN[j] : c; }).join("");

// подсветка токенов в показываемом тексте (норма сохраняет длину — индексы совпадают)
function mark(s, toks, clip = 0) {
  const n = norm(s);
  let at = -1, len = 0;
  for (const t of toks) {
    let i = n.indexOf(t), l = t.length;
    if (i < 0 && t.length >= 4) { const w = n.split(/\s+/).find((x) => x.length >= 3 && near(t, x)); if (w) { i = n.indexOf(w); l = Math.min(w.length, t.length + 1); } }
    if (i >= 0 && (at < 0 || i < at)) { at = i; len = l; }
  }
  if (at < 0) return esc(clip && s.length > clip ? s.slice(0, clip) + "…" : s);
  let lo = 0, hi = s.length;
  if (clip && s.length > clip) { lo = Math.max(0, at - 26); hi = Math.min(s.length, lo + clip); }
  return (lo ? "…" : "") + esc(s.slice(lo, at)) + "<mark>" + esc(s.slice(at, at + len)) + "</mark>" + esc(s.slice(at + len, hi)) + (hi < s.length ? "…" : "");
}

const S = { q: "", recent: readJSON("stone.recent", [], Array.isArray).filter((x) => typeof x === "string").slice(0, 6) };
function searchEl() {
  let d = $("#dSearch");
  if (d) return d;
  d = el("div", { class: "d-sp", id: "dSearch", role: "dialog", "aria-modal": "true" });
  // ← закрыть · [⌕ поле ✕]: слева стрелка, справа в поле — очистка строки
  d.innerHTML = `<div class="d-sp-glow"></div><div class="d-sp-head">${ib({ ic: "back", label: "searchClose", cls: "b-ghost d-sp-x" })}<label class="b-field is-text d-sp-field">${ic("search")}<input type="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" data-lbl="lbl.search" data-lbl-title="off">${ib({ ic: "close", label: "searchClear", cls: "d-sp-clr" })}</label></div><div class="d-sp-body"></div>`;
  document.body.appendChild(d);
  const inp = $("input", d);
  setLabel(inp, "search");
  inp.addEventListener("input", () => { S.q = inp.value; renderResults(); });
  inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { remember(S.q); inp.blur(); } });
  $(".d-sp-clr", d).onclick = (e) => { e.preventDefault(); inp.value = S.q = ""; renderResults(); inp.focus(); };
  $(".d-sp-x", d).onclick = closeSearch;
  $(".d-sp-body", d).addEventListener("click", (e) => {
    const q = e.target.closest("[data-q]");
    if (q) { inp.value = S.q = q.dataset.q; renderResults(); buzz(); return; }
    if (e.target.closest("[data-clr]")) { S.recent = []; localStorage.removeItem("stone.recent"); renderResults(); return; }
    const r = e.target.closest("[data-id]");
    if (r) { remember(S.q); buzz(); api.openSheet(byId(r.dataset.id)); }
  });
  // свайп вниз по шапке или прокрутка — прячем клавиатуру
  $(".d-sp-body", d).addEventListener("scroll", () => inp.blur(), { passive: true });
  return d;
}
function remember(q) {
  q = q.trim();
  if (q.length < 2) return;
  S.recent = [q, ...S.recent.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 6);
  localStorage.setItem("stone.recent", JSON.stringify(S.recent));
}
function labelSearch() {
  const d = searchEl();
  $("input", d).placeholder = T("dSearchPh");
}
function openSearch(q) {
  const d = searchEl();
  labelSearch();
  if (q != null) { S.q = q; $("input", d).value = q; }
  renderResults();
  d.classList.add("on");
  syncLock();
  // фокус сразу — на мобильном клавиатура откроется только из обработчика жеста
  $("input", d).focus({ preventScroll: true });
}
function closeSearch() { const d = $("#dSearch"); if (!d) return; d.classList.remove("on"); $("input", d).blur(); syncLock(); }

function resultRow(r, toks) {
  const it = r.it, b = r.best;
  const nameHTML = mark(it.name, toks);
  const def = esc(it.bud ? tr(it.flavor) : (tr(it.desc) || "").split(/[.!]/)[0]);
  let sub = def;
  if (b && b.f.k !== "name" && b.f.k !== "alias") {
    const show = tr(b.p.show);
    sub = `<em>${T("dIn")[b.f.k]}</em> ${mark(show, [b.tok], 90)}${b.f.k === "cat" || b.f.k === "type" ? " · " + def : ""}`;
  }
  const price = `${it.price} ฿${it.bud || it.unit ? `<small>${T("perG")}</small>` : ""}`;
  // строка выдачи — ссылка на позицию (название = содержимое), не «кнопка со словами»
  const row = el("button", { type: "button", class: "d-res" + (sold(it) ? " d-sold" : ""), "data-id": it.id });
  row.style.setProperty("--glow", glowOf(it));
  const th = el("span", { class: "d-res-th" }); th.appendChild(thumb(it, 56));
  row.appendChild(th);
  row.insertAdjacentHTML("beforeend", `<span class="d-res-tx"><b>${nameHTML}</b><small>${sub}</small></span><span class="d-res-r">${sold(it) ? `<i class="d-mini-sold">SOLD OUT</i>` : it.bud ? typeIc(it) : ""}<span class="mono">${price}</span></span>`);
  return row;
}
// быстрый поиск: чипы-иконки (лимон, манго, сон…), слово запроса — в aria-label / title
const quickChips = (n = QUICK.length) => QUICK.slice(0, n).map((q) => ib({ ic: q.ic, label: "quick", vars: { q: q[lang] }, cls: "b-chip", attrs: { "data-q": q[lang] } })).join("");
// недавнее: это запросы самого гостя (его текст, не подпись интерфейса) — показываем как есть
const recentChip = (w) => `<button type="button" class="b b-chip d-rc" data-q="${esc(w)}" data-lbl="lbl.recent" data-lbl-vars="${esc(JSON.stringify({ q: w }))}" aria-label="${esc(lbl("recent", { q: w }))}" title="${esc(lbl("recent", { q: w }))}">${ic("undo")}<span>${esc(w)}</span></button>`;
function renderResults() {
  const body = $("#dSearch .d-sp-body");
  if (!body) return;
  $("#dSearch .d-sp-clr").classList.toggle("off", !S.q); // классом: inline visible пробил бы скрытую панель
  const q = S.q.trim();
  body.innerHTML = "";
  if (!q) {
    body.innerHTML = `<div class="d-sp-sec"><div class="lbl">${T("dQuick")}</div><div class="d-sp-chips">${quickChips()}</div></div>
      ${S.recent.length ? `<div class="d-sp-sec"><div class="lbl">${T("dRecent")}${ib({ ic: "clear", label: "recentClear", cls: "b-ghost d-sp-clrr", attrs: { "data-clr": true } })}</div><div class="d-sp-chips">${S.recent.map(recentChip).join("")}</div></div>` : ""}
      <div class="d-sp-sec"><div class="lbl">${ic("hits")}${T("dHitsT")}</div><div class="d-sp-list" id="dSpHits"></div></div>
      <p class="d-sp-hint">${T("dHint")}</p>`;
    const L = $("#dSpHits", body);
    STRAINS.filter((x) => !sold(x)).sort(byRating).slice(0, 4).forEach((s) => L.appendChild(resultRow({ it: s, best: null }, [])));
    return;
  }
  let res = search(q), shownQ = null;
  if (!res.length) { const alt = swapLayout(q); const r2 = search(alt); if (r2.length) { res = r2; shownQ = alt; } }
  const toks = tokens(shownQ || q);
  if (!res.length) {
    body.innerHTML = `<div class="d-none"><div class="d-none-ufo">${ic("ufo")}<i></i></div><b>${pick(T("dNone"))}</b><p>${T("dNoneS")}</p><div class="d-sp-chips">${quickChips(5)}</div></div>`;
    return;
  }
  body.insertAdjacentHTML("beforeend", `<div class="d-sp-count"><b>${res.length}</b> ${plural(res.length, T("dFound"))}${shownQ ? ` · <span>${fmt(T("dLayout"), { q: esc(shownQ) })}</span>` : ""}</div>`);
  // группы по разделам меню, порядок — как в меню
  const groups = new Map();
  for (const r of res) { const c = catOf(r.it); if (!groups.has(c)) groups.set(c, []); groups.get(c).push(r); }
  const order = CATS.map((c) => c.id).filter((id) => groups.has(id));
  // раздел с лучшим совпадением — первым
  order.sort((a, b) => groups.get(b)[0].score - groups.get(a)[0].score);
  let n = 0;
  for (const id of order) {
    const c = CATS.find((x) => x.id === id);
    const sec = el("div", { class: "d-sp-sec" });
    sec.innerHTML = `<div class="lbl">${ic(c.ic)}${c[lang]} <span>${groups.get(id).length}</span></div>`;
    const list = el("div", { class: "d-sp-list" });
    for (const r of groups.get(id)) { const row = resultRow(r, toks); row.style.animationDelay = Math.min(n++, 10) * 22 + "ms"; list.appendChild(row); }
    sec.appendChild(list);
    body.appendChild(sec);
  }
}
// кнопка поиска: чип-иконка, прилипший к левому краю ленты категорий. Подложку (сплошной фон слева
// до края экрана + короткое затухание справа) несёт обёртка .d-sbox — у .b оба псевдоэлемента заняты
function injectSearchBtn() {
  const nav = $("#cats");
  if (!nav || nav.querySelector(".d-sbox")) return;
  const box = el("span", { class: "d-sbox" });
  box.innerHTML = ib({ ic: "search", label: "searchHint", title: "dSearchKey", num: "/", cls: "b-chip d-sbtn" }) + `<span class="d-sbox-sep" aria-hidden="true"></span>`;
  $(".d-sbtn", box).onclick = () => { buzz(); openSearch(); };
  nav.prepend(box);
}

/* ════════════════ ФИЛЬТРЫ ШИШЕК ════════════════ */
// границы ползунков — из текущих STRAINS; пульт меняет цены на лету, поэтому пересчитываем (syncRng)
const span = (k) => [Math.min(...STRAINS.map((s) => s[k])), Math.max(...STRAINS.map((s) => s[k]))];
const RNG = { thc: span("thc"), price: span("price") };
const F = { type: "", fx: new Set(), thc: [...RNG.thc], price: [...RNG.price], sort: "", dir: 1, open: false };
const fxCache = new Map(STRAINS.map((s) => [s.id, fxSet(s)]));
const passBase = (s, skip) => (skip === "type" || !F.type || s.type === F.type) && s.thc >= F.thc[0] && s.thc <= F.thc[1] && s.price >= F.price[0] && s.price <= F.price[1];
const passFx = (s, extra) => [...F.fx, ...(extra ? [extra] : [])].every((e) => fxCache.get(s.id)?.has(e));
const match = (s) => passBase(s) && passFx(s);
// цены/ТГК изменились: границы, что стояли на краю, едут за краем; остальные — в новые пределы
function syncRng() {
  let changed = false;
  for (const k of ["thc", "price"]) {
    const [o0, o1] = RNG[k], [n0, n1] = span(k);
    if (o0 === n0 && o1 === n1) continue;
    changed = true;
    const lo = F[k][0] <= o0 ? n0 : Math.min(n1, Math.max(n0, F[k][0]));
    const hi = F[k][1] >= o1 ? n1 : Math.min(n1, Math.max(lo, F[k][1]));
    RNG[k] = [n0, n1];
    F[k] = [lo, hi];
  }
  // панель уже стоит — перерисуем ползунки и гистограмму под новые пределы
  const box = changed && $(".d-fbar .d-ranges > div");
  if (box) box.innerHTML = rangeHTML("thc", T("thc"), "%") + rangeHTML("price", T("dPrice"), " ฿");
  return changed;
}
const isDirty = () => F.type || F.fx.size || F.thc[0] !== RNG.thc[0] || F.thc[1] !== RNG.thc[1] || F.price[0] !== RNG.price[0] || F.price[1] !== RNG.price[1] || F.sort;
const SORTS = {
  rating: (a, b) => byRating(a, b),
  thc: (a, b) => b.thc - a.thc || byRating(a, b),
  price: (a, b) => a.price - b.price || byRating(a, b),
  az: (a, b) => a.name.localeCompare(b.name),
};
function ordered() {
  const base = STRAINS.filter(match);
  if (F.sort) base.sort((a, b) => SORTS[F.sort](a, b) * F.dir);
  // закончившиеся — всегда в конце
  return base.filter((s) => !sold(s)).concat(base.filter(sold));
}

function rangeHTML(k, label, unit) {
  const [a, b] = RNG[k], step = k === "price" ? 10 : 1, L = k === "price" ? ["priceMin", "priceMax"] : ["thcMin", "thcMax"];
  // гистограмма: сколько сортов в каждой «корзинке»
  const N = 12, bins = Array(N).fill(0);
  STRAINS.forEach((s) => bins[Math.min(N - 1, Math.floor(((s[k] - a) / (b - a || 1)) * N))]++);
  const mx = Math.max(...bins);
  const inp = (e) => `<input type="range" min="${a}" max="${b}" step="${step}" value="${F[k][e]}" data-e="${e}" data-lbl="lbl.${L[e]}" data-lbl-title="off" aria-label="${esc(lbl(L[e]))}">`;
  return `<div class="d-range" data-k="${k}"><div class="d-range-h">${ic(k === "price" ? "cheap" : "thc")}<span>${label}</span><b></b></div>
    <div class="d-hist">${bins.map((n, i) => `<i data-i="${i}" style="height:${n ? 18 + (n / mx) * 82 : 6}%"></i>`).join("")}</div>
    <div class="d-range-t"><div class="d-range-fill"></div>${inp(0)}${inp(1)}</div>
    <div class="d-range-s mono"><span>${a}${unit}</span><span>${b}${unit}</span></div></div>`;
}
// сортировки: иконка + стрелка направления у активной; у «А–Я» стрелка и есть иконка
const SORT_IC = { rating: "star", thc: "thc", price: "cheap", az: "sort-down" };
const SORT_LBL = { rating: "sortRating", thc: "sortThc", price: "sortPrice", az: "sortName" };
const SORT_ON = { rating: "dSrtRating", thc: "dSrtThc", price: "dSrtPrice", az: "dSrtName" };
const TYPES = [["", "menu", "typeAll"], ["indica", "type-indica", "typeIndica"], ["sativa", "type-sativa", "typeSativa"], ["hybrid", "type-hybrid", "typeHybrid"]];
const grpAttr = (key) => `data-lbl="lbl.${key}" data-lbl-title="off" aria-label="${esc(lbl(key))}"`;
function fbarHTML() {
  // ряд 1: тип (сегмент) · ТГК/цена (раскрывает ползунки, бейдж = сколько задано) · сброс
  const seg = TYPES.map(([t, icon, key]) => ib({ ic: icon, label: key, cls: "d-t-" + (t || "all"), attrs: { role: "radio", "aria-checked": "false", "data-type": t } })).join("");
  const fx = Object.entries(EFFECTS).map(([k, e]) => ib({ ic: e.ic, label: fxKey(0), vars: { name: e[lang], n: 0 }, cls: "b-chip", pressed: false, count: 0, attrs: { "data-fx": k } })).join("");
  const sorts = Object.keys(SORT_IC).map((k) => ib({ ic: SORT_IC[k], label: SORT_LBL[k], cls: "b-chip d-sortb", pressed: false, attrs: { "data-sort": k } }).replace(/<\/button>$/, `${ic("sort-down", "d-dir")}</button>`)).join("");
  return `<div class="d-frow"><div class="b-seg d-tseg" role="radiogroup" ${grpAttr("dType")}>${seg}</div><span class="d-gap"></span>
      ${ib({ ic: "sliders", label: "thcPrice", cls: "b-toggle d-more", pressed: false, badge: 0, attrs: { "aria-expanded": "false", "aria-controls": "dRanges" } })}
      ${ib({ ic: "reset", label: "resetFilters", cls: "b-ghost d-reset", disabled: true })}</div>
    <div class="d-fx" role="group" ${grpAttr("dFx")}>${fx}</div>
    <div class="d-row" role="group" ${grpAttr("dSort")}>${sorts}</div>
    <div class="d-ranges" id="dRanges"><div>${rangeHTML("thc", T("thc"), "%")}${rangeHTML("price", T("dPrice"), " ฿")}</div></div>
    <div class="d-stat mono"></div>`;
}
function injectFilters(sec) {
  if (sec.querySelector(".d-fbar")) return;
  const grid = sec.querySelector(".grid");
  if (!grid) return;
  const bar = el("div", { class: "d-fbar" });
  bar.innerHTML = fbarHTML();
  grid.before(bar);
  grid.classList.add("d-grid");
  const empty = el("div", { class: "d-empty" });
  grid.after(empty);
  // пустой результат на экране — прячем FAB (класс на body, CSS в discover.css)
  if (window.IntersectionObserver) new IntersectionObserver(([e]) => document.body.classList.toggle("d-empty-in", e.isIntersecting && empty.classList.contains("on"))).observe(empty);
  bar.addEventListener("click", (e) => {
    const t = e.target.closest("button");
    if (!t || t.disabled) return;
    if (t.dataset.type != null) F.type = t.dataset.type;
    else if (t.dataset.fx) F.fx.has(t.dataset.fx) ? F.fx.delete(t.dataset.fx) : F.fx.add(t.dataset.fx);
    else if (t.dataset.sort) { if (F.sort === t.dataset.sort) F.dir *= -1; else { F.sort = t.dataset.sort; F.dir = 1; } }
    else if (t.classList.contains("d-more")) { F.open = !F.open; syncBar(); buzz(); return; }
    else if (t.classList.contains("d-reset")) return resetFilters();
    else return;
    buzz();
    applyFilters();
  });
  // сегмент типа — радиогруппа: стрелки ← → двигают выбор (как у системных радио)
  $(".d-tseg", bar).addEventListener("keydown", (e) => {
    const k = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
    if (!k) return;
    e.preventDefault();
    const bs = $$(".d-tseg > .b", bar), i = (bs.findIndex((b) => b.dataset.type === F.type) + k + bs.length) % bs.length;
    F.type = bs[i].dataset.type; buzz(); applyFilters(); bs[i].focus();
  });
  // делегирование: ползунки перерисовываются при смене цен (syncRng), слушатель остаётся
  bar.addEventListener("input", (e) => {
    const r = e.target.closest(".d-range");
    if (!r) return;
    const k = r.dataset.k, [i0, i1] = r.querySelectorAll("input");
    let a = +i0.value, b = +i1.value;
    if (a > b) { if (e.target === i0) a = b; else b = a; i0.value = a; i1.value = b; }
    F[k] = [a, b];
    syncBar();
    clearTimeout(bar._t);
    bar._t = setTimeout(applyFilters, 90);
  });
  empty.addEventListener("click", (e) => { if (e.target.closest("button")) resetFilters(); });
}
function resetFilters() {
  Object.assign(F, { type: "", fx: new Set(), thc: [...RNG.thc], price: [...RNG.price], sort: "", dir: 1 });
  $$(".d-range input").forEach((i) => (i.value = i.dataset.e === "0" ? i.min : i.max));
  buzz(12);
  applyFilters();
}
// состояние панели: выбор — aria (checked/pressed), счётчики фасетов, диапазоны
function syncBar() {
  const bar = $(".d-fbar");
  if (!bar) return;
  // тип: одна выбранная, в табуляции только она (roving tabindex)
  $$(".d-tseg > .b", bar).forEach((b) => { const on = b.dataset.type === F.type; b.setAttribute("aria-checked", String(on)); b.tabIndex = on ? 0 : -1; });
  bar.dataset.type = F.type;
  // эффекты: число = сколько сортов будет с этим эффектом; ноль — тусклый чип
  $$(".d-fx [data-fx]", bar).forEach((b) => {
    const k = b.dataset.fx, act = F.fx.has(k);
    const n = STRAINS.filter((s) => passBase(s) && passFx(s, act ? null : k)).length;
    setPressed(b, act);
    b.classList.toggle("is-empty", !act && !n);
    const cnt = b.querySelector(".b-n"); if (cnt && cnt.textContent !== String(n)) cnt.textContent = n;
    setLabel(b, fxKey(n), { name: EFFECTS[k][lang], n });
  });
  // сортировки: активная — красная рамка + полоса снизу, стрелка показывает направление
  $$(".d-sortb", bar).forEach((b) => {
    const k = b.dataset.sort, a = k === F.sort, up = F.dir < 0;
    setPressed(b, a);
    setLabel(b, a ? SORT_ON[k] + (up ? "D" : "A") : SORT_LBL[k]);
    // рейтинг и ТГК по умолчанию «сверху больше», цена и А–Я — «сверху меньше»
    const desc = (k === "rating" || k === "thc") !== up;
    const use = b.querySelector(".d-dir use"); if (use) use.setAttribute("href", desc ? "#ic-sort-down" : "#ic-sort-up");
    if (k === "az") b.querySelector(".ic:not(.d-dir) use")?.setAttribute("href", a && up ? "#ic-sort-up" : "#ic-sort-down");
  });
  const more = $(".d-more", bar);
  const nOn = (F.thc[0] !== RNG.thc[0] || F.thc[1] !== RNG.thc[1] ? 1 : 0) + (F.price[0] !== RNG.price[0] || F.price[1] !== RNG.price[1] ? 1 : 0);
  setPressed(more, F.open);
  more.setAttribute("aria-expanded", String(F.open));
  setBadge(more, nOn);
  setLabel(more, nOn ? "thcPriceOn" : "thcPrice", nOn ? { n: nOn } : undefined);
  bar.classList.toggle("open", F.open);
  $(".d-ranges", bar).inert = !F.open; // свёрнутые ползунки не ловят Tab
  $$(".d-range", bar).forEach((r) => {
    const k = r.dataset.k, [a, b] = RNG[k], u = k === "price" ? " ฿" : "%";
    $(".d-range-h b", r).textContent = `${F[k][0]}${u} — ${F[k][1]}${u}`;
    const f = $(".d-range-fill", r);
    f.style.left = ((F[k][0] - a) / (b - a)) * 100 + "%";
    f.style.right = (1 - (F[k][1] - a) / (b - a)) * 100 + "%";
    $$(".d-hist i", r).forEach((h) => { const i = +h.dataset.i, lo = a + ((b - a) * i) / 12, hi = a + ((b - a) * (i + 1)) / 12; h.classList.toggle("in", hi > F[k][0] && lo <= F[k][1]); });
  });
  const list = STRAINS.filter(match);
  $(".d-stat", bar).innerHTML = fmt(T("dShown"), { n: `<b>${list.length}</b>`, t: STRAINS.length });
  const dirty = !!isDirty();
  $(".d-stat", bar).classList.toggle("on", dirty);
  $(".d-reset", bar).disabled = !dirty;
}
// FLIP: запомнили, где были карточки → переставили → анимируем из старых мест
function applyFilters(animate = true) {
  syncBar();
  const grid = $("#sec-flower .grid");
  if (!grid) return;
  const cards = $$(":scope > .card", grid);
  const byCard = new Map(cards.map((c) => [c.dataset.id, c]));
  const list = ordered(), show = new Set(list.map((s) => s.id));
  const gr = grid.getBoundingClientRect();
  const first = new Map();
  const doAnim = animate && !still && gr.bottom > -200 && gr.top < innerHeight + 200;
  if (doAnim) for (const c of cards) if (!c.classList.contains("d-hide")) first.set(c, c.getBoundingClientRect());
  // уходящие — призраки на старом месте
  const ghosts = [];
  if (doAnim) for (const c of cards) {
    if (show.has(c.dataset.id) || c.classList.contains("d-hide")) continue;
    const r = first.get(c), gh = c.cloneNode(true);
    c.querySelectorAll("canvas").forEach((cv, i) => { const t = gh.querySelectorAll("canvas")[i]; t.getContext("2d").drawImage(cv, 0, 0); });
    Object.assign(gh.style, { position: "absolute", left: r.left - gr.left + "px", top: r.top - gr.top + "px", width: r.width + "px", height: r.height + "px", margin: 0, pointerEvents: "none", zIndex: 0 });
    gh.classList.add("d-ghost");
    ghosts.push(gh);
  }
  for (const s of list) { const c = byCard.get(s.id); if (c) { c.classList.remove("d-hide"); grid.appendChild(c); } }
  for (const c of cards) if (!show.has(c.dataset.id)) { c.classList.add("d-hide"); grid.appendChild(c); }
  ghosts.forEach((g) => { grid.appendChild(g); g.animate([{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(0.86)" }], { duration: 260, easing: "ease-in", fill: "forwards" }).onfinish = () => g.remove(); });
  if (doAnim) {
    let k = 0;
    for (const s of list) {
      const c = byCard.get(s.id); if (!c) continue;
      const a = first.get(c), b = c.getBoundingClientRect();
      if (b.top > innerHeight + 100 || b.bottom < -100) { if (!a) continue; }
      if (a) {
        const dx = a.left - b.left, dy = a.top - b.top;
        if (dx || dy) c.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: "none" }], { duration: 520, easing: "cubic-bezier(.2,.8,.2,1)" });
      } else c.animate([{ opacity: 0, transform: "scale(0.85) translateY(14px)" }, { opacity: 1, transform: "none" }], { duration: 420, delay: 60 + Math.min(k++, 8) * 35, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" });
    }
  }
  // пусто
  const empty = $("#sec-flower .d-empty");
  if (empty) {
    const was = empty.classList.contains("on");
    empty.classList.toggle("on", !list.length);
    if (list.length) document.body.classList.remove("d-empty-in");
    if (!list.length && !was) empty.innerHTML = `<div class="d-empty-ufo">${ic("ufo")}<i></i></div><b>${pick(T("dEmptyT"))}</b><p>${T("dEmptyS")}</p>${ib({ ic: "reset", label: "resetFilters", cls: "b-primary lg" })}`;
  }
}

/* ════════════════ ХИТЫ НЕДЕЛИ ════════════════ */
const hitAdd = (s) => sold(s)
  ? ib({ ic: "sold-out", label: "soldOut", cls: "b-ghost d-hit-add", attrs: { "aria-disabled": "true" } })
  : ib({ ic: "cart-add", label: "dAdd1g", vars: { name: s.name, p: s.price }, num: s.price, cur: "฿", cls: "b-primary d-hit-add" });
function injectHits(sec) {
  if (sec.querySelector(".d-hits")) return;
  const list = STRAINS.filter((s) => COMMUNITY[s.id]).sort(byRating).slice(0, 6);
  const box = el("div", { class: "d-hits" });
  box.innerHTML = `<div class="d-hits-h"><div><div class="kicker">${fmt(T("dHitsK"), { w: week() })}</div><h3>${ic("hits")}${T("dHitsT")}</h3></div><div class="d-arr">${ib({ ic: "back", label: "scrollPrev", cls: "b-ghost", attrs: { "data-d": "-1" } })}${ib({ ic: "next", label: "scrollNext", cls: "b-ghost", attrs: { "data-d": "1" } })}</div></div><div class="d-hits-track"></div><div class="d-dots">${list.map(() => "<i></i>").join("")}</div>`;
  const track = $(".d-hits-track", box);
  list.forEach((s, i) => {
    const c = COMMUNITY[s.id];
    // как карточка меню: вся площадь — растянутая кнопка «открыть» (Enter и Пробел — даром), поверх неё — «в заказ»
    const card = el("article", { class: "d-hit" + (sold(s) ? " d-sold" : ""), "data-id": s.id });
    card.style.setProperty("--glow", glowOf(s));
    card.insertAdjacentHTML("beforeend", `<button type="button" class="d-hit-open" aria-label="${esc(lbl("openItem", { name: s.name }))}" data-lbl="lbl.openItem" data-lbl-vars="${esc(JSON.stringify({ name: s.name }))}" data-lbl-title="off"></button>`);
    const art = el("div", { class: "d-hit-art" });
    art.appendChild(thumb(s, 260));
    art.insertAdjacentHTML("beforeend", `<span class="d-rank">${String(i + 1).padStart(2, "0")}</span>${i === 0 ? `<span class="d-crown" role="img" aria-label="${esc(lbl("hitOfWeek"))}" title="${esc(lbl("hitOfWeek"))}" data-tip="${esc(lbl("hitOfWeek"))}">${ic("crown")}<b>1</b></span>` : ""}${typeIc(s)}${sold(s) ? stamp() : ""}`);
    card.appendChild(art);
    card.insertAdjacentHTML("beforeend", `<div class="d-hit-b"><div class="d-hit-rate">${starsHTML(c.rating)}<b>${c.rating.toFixed(1)}</b><small>${kfmt(c.reviews)} ${T("dRev")}</small></div>
      <div class="d-hit-nm">${esc(s.name)}</div><div class="d-hit-fl">${esc(tr(s.flavor))}</div>
      <div class="d-hit-row"><span class="mono">${ic("thc")}<b>${s.thc}%</b></span>${hitAdd(s)}</div></div>`);
    track.appendChild(card);
  });
  // после шапки раздела и подзаголовка
  const anchor = sec.querySelector("p.sub") || sec.querySelector(".ph-band") || sec.querySelector("h2");
  anchor.after(box);
  track.addEventListener("click", (e) => {
    const card = e.target.closest(".d-hit"); if (!card) return;
    const s = byId(card.dataset.id);
    const b = e.target.closest(".d-hit-add");
    if (b) {
      if (sold(s)) { buzz(30); return toast(T("dSoldToast")); }
      api.addToCart({ key: s.id + "@1", kind: "s", id: s.id, name: `${s.name} · 1 ${T("grams")}`, price: s.price });
      toast(`${T("added")}: ${s.name}`);
      b.classList.remove("pop"); void b.offsetWidth; b.classList.add("pop");
      return;
    }
    api.openSheet(s);
  });
  const dots = $$(".d-dots i", box);
  const sync = () => {
    const w = track.firstElementChild.getBoundingClientRect().width + 12;
    const i = clamp(Math.round(track.scrollLeft / w), 0, dots.length - 1);
    dots.forEach((d, k) => d.classList.toggle("on", k === i));
  };
  track.addEventListener("scroll", () => requestAnimationFrame(sync), { passive: true });
  box.querySelectorAll("[data-d]").forEach((b) => (b.onclick = () => { const w = track.firstElementChild.getBoundingClientRect().width + 12; track.scrollBy({ left: +b.dataset.d * w, behavior: still ? "auto" : "smooth" }); }));
  sync();
}

/* ════════════════ ПЛИТКА КВИЗА ════════════════ */
// карточка-баннер: слова — в заголовке и подводке, нажимается иконка-кнопка (и вся карточка мышью/тапом)
function injectQuizTile(sec) {
  if (sec.querySelector(".d-qtile")) return;
  const t = el("div", { class: "d-qtile", "data-quiz": "" });
  const orb = ["party", "sunset", "creative", "sleep", "social"].map((v) => `<i>${ic(QUIZ.vibe[v].ic)}</i>`).join("");
  t.innerHTML = `<span class="d-qtile-bg" aria-hidden="true"></span><span class="d-qtile-orb" aria-hidden="true">${orb}<b>97<small>%</small></b></span>
    <span class="kicker">${T("dQK")}</span><h3 class="d-qtile-t">${T("dQT")[0]}<br><em>${T("dQT")[1]}</em></h3><p class="d-qtile-p">${T("dQP")}</p>${ib({ ic: "quiz", label: "dQuizGo", cls: "b-primary lg d-qgo", attrs: { "data-quiz": true } })}`;
  (sec.querySelector(".d-hits") || sec.querySelector("p.sub") || sec.querySelector("h2")).after(t);
}
// значок над заголовком первого слайда — иконка-кнопка, ряд кнопок слайда не переносится
function injectHeroBtn() {
  const k = $("#slides .s1 .kicker");
  if (!k || k.parentElement.querySelector(".d-herob")) return;
  k.insertAdjacentHTML("beforebegin", ib({ ic: "quiz", label: "quiz", cls: "b-glass d-herob", attrs: { "data-quiz": true } }));
}

/* ════════════════ SOLD OUT + сравнение на карточках ════════════════ */
const cmpBtn = (id, cls) => ib({ ic: "compare", label: "compare", labelOn: "comparing", pressed: cmp.includes(id), badge: 0, cls: "b-toggle " + cls, attrs: { "data-cmp": id } });
function decorateCards(menu) {
  menu.querySelectorAll(".card[data-id]").forEach((c) => {
    const it = byId(c.dataset.id), art = c.querySelector(".art");
    if (!it || !art) return;
    c.classList.toggle("d-sold", sold(it));
    if (sold(it) && !art.querySelector(".d-stamp")) art.insertAdjacentHTML("beforeend", stamp());
    // карточку мог построить app.js раньше, чем пометка ?soldout= дошла до данных: имя «+» — «Закончилось: …»
    const add = c.querySelector(".c-add");
    if (add && sold(it) && add.getAttribute("aria-disabled") !== "true") { add.setAttribute("aria-disabled", "true"); add.dataset.lblTitle = "lbl.soldOut"; setLabel(add, "lbl.scSoldItem", { name: it.name }); }
    // карточка — <button>, поэтому переключатель — span role=button того же вида (.b)
    if (it.bud && !art.querySelector(".d-cmp")) art.insertAdjacentHTML("beforeend", asSpan(cmpBtn(it.id, "b-glass d-cmp")));
  });
  syncCmp();
}
// перехват кликов раньше app.js: «сравнить» не открывает шторку, «+» у закончившегося молчит
document.addEventListener("click", (e) => {
  const cb = e.target.closest(".d-cmp");
  if (cb) { e.stopPropagation(); e.preventDefault(); toggleCmp(cb.dataset.cmp, cb); return; }
  const add = e.target.closest(".card.d-sold .c-add");
  if (add) { e.stopPropagation(); e.preventDefault(); toast(T("dSoldToast")); buzz(30); const s = add.closest(".card").querySelector(".d-stamp"); s && s.animate([{ transform: "translate(-50%,-50%) rotate(-12deg) scale(1)" }, { transform: "translate(-50%,-50%) rotate(-12deg) scale(1.18)" }, { transform: "translate(-50%,-50%) rotate(-12deg) scale(1)" }], { duration: 380 }); return; }
}, true);
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.classList?.contains("d-cmp")) { e.preventDefault(); e.stopPropagation(); toggleCmp(e.target.dataset.cmp, e.target); }
}, true);
document.addEventListener("click", (e) => { if (e.target.closest("[data-quiz]")) { buzz(); openQuiz(); } });

// шторка товара: переключатель «сравнить» и SOLD OUT
on("sheet:open", ({ item, el: Sh }) => {
  const body = Sh.querySelector(".sh-body");
  if (item.bud && body && !body.querySelector(".d-shcmp")) {
    // в ряд действий шторки, перед «В заказ»: [макро][в джойнт][сравнить][в заказ]
    const act = body.querySelector(".sh-actions"), add = act?.querySelector("#shAdd");
    if (add) add.insertAdjacentHTML("beforebegin", cmpBtn(item.id, "b-ghost lg d-shcmp"));
    else (body.querySelector(":scope > .tag") || body.querySelector("h3")).insertAdjacentHTML("afterend", cmpBtn(item.id, "d-shcmp"));
    const b = body.querySelector(".d-shcmp");
    b.onclick = () => { toggleCmp(item.id, b); };
    syncCmp();
  }
  if (sold(item)) {
    const art = Sh.querySelector(".sh-art");
    if (art && !art.querySelector(".d-stamp")) art.insertAdjacentHTML("beforeend", stamp());
    // покупка выключена; слов в кнопку не дописываем — имя «Закончилось» в aria-label / title
    for (const id of ["#shAdd", "#shJ"]) { const b = Sh.querySelector(id); if (b) { b.disabled = true; b.classList.add("d-soldbtn"); setLabel(b, "soldOut"); } }
    const act = Sh.querySelector(".sh-actions");
    if (act && !Sh.querySelector(".d-soldnote")) act.insertAdjacentHTML("beforebegin", `<div class="d-soldnote">${ic("sold-out")}<span>${T("dSoldNote")}</span></div>`);
  }
});
// конструктор: закончившийся сорт не добавить (разметку строит app.js, мы только помечаем)
function markBuilder() {
  $$("#bBody .srow").forEach((r) => {
    const nm = r.querySelector(".nm")?.textContent;
    const s = STRAINS.find((x) => x.name === nm);
    r.classList.toggle("d-sold", sold(s));
  });
}
onReady(() => {
  const b = $("#bBody");
  if (b) new MutationObserver(markBuilder).observe(b, { childList: true });
  b?.addEventListener("click", (e) => {
    const r = e.target.closest(".srow.d-sold");
    if (r && e.target.closest(".tg") && !r.classList.contains("on")) { e.stopPropagation(); toast(T("dSoldToast")); buzz(30); }
  }, true);
});

/* ════════════════ СРАВНЕНИЕ ════════════════ */
let cmp = (() => { try { return JSON.parse(localStorage.getItem("stone.cmp") || "[]").filter((id) => STRAINS.some((s) => s.id === id)).slice(0, 3); } catch { return []; } })();
const CMPC = ["#ff3427", "#f5a623", "#e8e9ec"]; // GTR: red / amber / white — three slots must stay distinguishable
function toggleCmp(id, src) {
  const i = cmp.indexOf(id);
  if (i >= 0) cmp.splice(i, 1);
  else {
    if (cmp.length >= 3) { toast(T("dCmpMax")); buzz(40); $(".d-tray")?.animate([{ transform: "none" }, { transform: "translateX(-8px)" }, { transform: "translateX(8px)" }, { transform: "none" }], { duration: 320 }); return; }
    cmp.push(id);
    flyToTray(id, src);
  }
  buzz(12);
  localStorage.setItem("stone.cmp", JSON.stringify(cmp));
  syncCmp();
  if ($(".d-cs.on")) cmp.length ? renderCompare() : closeCompare();
}
function syncCmp() {
  // выбран: красная рамка + полоса снизу (b-toggle) и номер места в цвете слота
  $$(".d-cmp, .d-shcmp").forEach((b) => {
    const k = cmp.indexOf(b.dataset.cmp);
    setPressed(b, k >= 0);
    setBadge(b, k >= 0 ? k + 1 : 0);
    b.style.setProperty("--cc", k >= 0 ? CMPC[k] : "");
  });
  renderTray();
}
const clearCmp = () => { cmp = []; localStorage.setItem("stone.cmp", "[]"); buzz(); syncCmp(); };
function trayEl() {
  let t = $(".d-tray");
  if (t) return t;
  t = el("div", { class: "d-tray", role: "region", "data-lbl-title": "off" });
  document.body.appendChild(t);
  t.addEventListener("click", (e) => {
    if (e.target.closest(".d-tray-x")) return clearCmp();
    const sl = e.target.closest("[data-rm]");
    if (sl) return toggleCmp(sl.dataset.rm);
    const go = e.target.closest(".d-tray-go");
    if (go && !go.disabled) openCompare();
  });
  return t;
}
function renderTray() {
  const t = trayEl();
  t.classList.toggle("on", cmp.length > 0 && !$(".d-cs.on") && scrollY > innerHeight * 0.6);
  t.inert = !t.classList.contains("on");
  setLabel(t, "dCmpOpenN", { n: cmp.length });
  document.body.classList.toggle("d-tray-on", cmp.length > 0);
  const slots = [0, 1, 2].map((i) => {
    const s = cmp[i] && byId(cmp[i]);
    // занятое место — кнопка «убрать» с миниатюрой; свободное — плашка «+»
    return s ? ib({ ic: "close", label: "cmpRemove", vars: { name: s.name }, cls: "d-slot", attrs: { "data-rm": s.id, style: `--cc:${CMPC[i]}` } })
      : `<span class="d-slot d-slot-e" role="img" aria-label="${esc(lbl("cmpSlotEmpty"))}">${ic("plus")}</span>`;
  }).join("");
  // без слов: миниатюры в слотах, «сравнить» — весы + «n/3», свободное место — «+»
  t.innerHTML = `<div class="d-slots">${slots}</div>${ib({ ic: "compare", label: "cmpOpen", num: `${cmp.length}/3`, cls: "b-primary d-tray-go", disabled: cmp.length < 2 })}${ib({ ic: "clear", label: "cmpClear", cls: "b-ghost d-tray-x" })}`;
  $$(".d-slot[data-rm]", t).forEach((b) => b.prepend(thumb(byId(b.dataset.rm), 44)));
}
// миниатюра «летит» с карточки в лоток
function flyToTray(id, src) {
  if (still || !src) return;
  requestAnimationFrame(() => {
    const slot = $$(".d-tray .d-slot")[cmp.indexOf(id)];
    const from = (src.closest(".card") || src).getBoundingClientRect();
    if (!slot) return;
    const to = slot.getBoundingClientRect(), m = new DOMMatrix(getComputedStyle(slot.closest(".d-tray")).transform);
    to.y -= m.m42;
    const f = thumb(byId(id), 60);
    f.className = "d-fly";
    document.body.appendChild(f);
    const x0 = from.left + from.width / 2 - 30, y0 = from.top + Math.min(from.height, from.width) / 2 - 30;
    const x1 = to.x + to.width / 2 - 30, y1 = to.y + to.height / 2 - 30;
    f.animate([{ transform: `translate(${x0}px,${y0}px) scale(1.6)`, opacity: 0.2 }, { transform: `translate(${(x0 + x1) / 2}px,${Math.min(y0, y1) - 80}px) scale(1.1)`, opacity: 1, offset: 0.45 }, { transform: `translate(${x1}px,${y1}px) scale(0.7)`, opacity: 1 }], { duration: 640, easing: "cubic-bezier(.5,0,.3,1)" }).onfinish = () => { f.remove(); slot.animate([{ transform: "scale(1.18)" }, { transform: "scale(1)" }], { duration: 300, easing: "cubic-bezier(.2,.9,.3,1.4)" }); };
  });
}
function compareEl() {
  let d = $(".d-cs");
  if (d) return d;
  const ov = el("div", { class: "d-cs-ov" });
  d = el("div", { class: "d-cs", role: "dialog", "aria-modal": "true", "data-lbl-title": "off" });
  document.body.append(ov, d);
  ov.onclick = closeCompare;
  d.addEventListener("click", (e) => {
    const t = e.target.closest("[data-a]");
    if (!t) return;
    const a = t.dataset.a, id = t.dataset.id;
    if (a === "x") closeCompare();
    else if (a === "clear") { clearCmp(); closeCompare(); }
    else if (a === "rm") toggleCmp(id);
    else if (a === "open") api.openSheet(byId(id));
    else if (a === "mix") {
      const g = cmp.length === 3 ? 0.4 : 0.5;
      closeCompare();
      api.openBuilder({ preset: { strains: cmp.filter((x) => !sold(byId(x))).map((x) => ({ id: x, g })), method: "cone", size: "ks", sizeAuto: false, paper: "hemp", filter: "crutch", addons: [], toppings: [] }, step: 6 });
    }
  });
  return d;
}
function openCompare() {
  if (!cmp.length) return;
  const d = compareEl();
  renderCompare();
  d.scrollTop = 0;
  d.classList.add("on"); $(".d-cs-ov").classList.add("on");
  syncLock(); renderTray(); buzz(15);
  requestAnimationFrame(() => $("[data-a='x']", d)?.focus({ preventScroll: true }));
}
function closeCompare() { const d = $(".d-cs"); if (!d) return; d.classList.remove("on"); $(".d-cs-ov").classList.remove("on"); syncLock(); renderTray(); }
function renderCompare() {
  const d = compareEl(), list = cmp.map(byId).filter(Boolean), n = list.length;
  const best = (f, dir = 1) => list.reduce((a, b) => (f(b) * dir > f(a) * dir ? b : a), list[0]);
  const top = best((s) => s.thc), cheap = best((s) => s.price, -1);
  const fxCount = {};
  list.forEach((s) => s.effects.forEach((e) => (fxCount[e] = (fxCount[e] || 0) + 1)));
  const col = (fn) => `<div class="d-cs-cols">${list.map((s, i) => `<div class="d-cs-c" style="--cc:${CMPC[i]}">${fn(s, i)}</div>`).join("")}</div>`;
  const bar = (v, max, i, lb) => `<div class="d-bar"><span>${lb}</span><i><b style="width:${(v / max) * 100}%;background:${CMPC[i]};box-shadow:0 0 12px ${CMPC[i]}"></b></i><em>${v}%</em></div>`;
  d.style.setProperty("--n", n);
  setLabel(d, "dCmpOpenN", { n });
  d.innerHTML = `<div class="grab"></div><div class="d-cs-h"><div><div class="kicker">${ic("compare")}${n} / 3</div><h3>${T("dCmpT")}</h3></div>${ib({ ic: "clear", label: "cmpClear", cls: "b-ghost", attrs: { "data-a": "clear" } })}${ib({ ic: "close", label: "cmpClose", cls: "b-ghost", attrs: { "data-a": "x" } })}</div>
    <div class="d-cs-heads">${col((s) => `${ib({ ic: "close", label: "cmpRemove", vars: { name: s.name }, cls: "b-ghost d-cs-rm", attrs: { "data-a": "rm", "data-id": s.id } })}<button type="button" class="d-cs-th" data-a="open" data-id="${s.id}" style="--glow:${glowOf(s)}" aria-label="${esc(lbl("openItem", { name: s.name }))}" title="${esc(lbl("openItem", { name: s.name }))}"></button><div class="d-cs-nm">${esc(s.name)}</div>${typeIc(s)}${sold(s) ? `<i class="d-mini-sold">SOLD OUT</i>` : ""}`)}</div>
    ${n < 2 ? `<div class="d-cs-more">${ic("plus")}${T("dCmpMore")}</div>` : ""}
    <div class="d-cs-sec"><div class="lbl">${T("dCmpRadar")}</div><div class="d-radar"><canvas></canvas></div><div class="d-legend">${list.map((s, i) => `<span style="--cc:${CMPC[i]}"><i></i>${esc(s.name)}</span>`).join("")}</div></div>
    <div class="d-cs-sec"><div class="lbl">${T("dCmpPot")}</div>${col((s, i) => `${bar(s.thc, 30, i, T("thc"))}${bar(s.cbd, 1, i, T("cbd"))}${n > 1 && s === top ? plaque("strong", T("dCmpTop"), "d-badge") : ""}`)}</div>
    <div class="d-cs-sec"><div class="lbl d-spec-l">${T("indica")}${ic("spectrum")}${T("sativa")}</div><div class="spectrum d-spec">${list.map((s, i) => `<i style="left:${s.sativa}%;--cc:${CMPC[i]}"><b>${s.sativa}</b></i>`).join("")}</div></div>
    <div class="d-cs-sec"><div class="lbl">${T("dCmpFx")}</div>${col((s) => `<div class="d-fxs">${s.effects.map((e) => { const sh = n > 1 && fxCount[e] > 1; return plaque(EFFECTS[e].ic, sh ? lbl("dFxShared", { name: EFFECTS[e][lang] }) : EFFECTS[e][lang], sh ? "shared" : ""); }).join("")}</div>`)}</div>
    <div class="d-cs-sec"><div class="lbl">${T("dCmpComm")}</div>${col((s) => { const c = COMMUNITY[s.id]; return c ? `<div class="d-cs-rate">${starsHTML(c.rating)}<b>${c.rating.toFixed(1)}</b><small>${kfmt(c.reviews)} ${T("dRev")}</small></div><p class="d-cs-say">${esc(tr(c.say))}</p>` : `<span class="d-cs-na">—</span>`; })}</div>
    <div class="d-cs-sec"><div class="lbl">${T("dCmpPrice")}</div>${col((s) => `<div class="d-cs-price">${s.price}<small> ฿${T("perG")}</small></div>${n > 1 && s === cheap ? plaque("cheap", T("dCmpBest"), "d-badge") : ""}`)}</div>
    <div class="d-cs-sec"><div class="lbl">${T("dCmpFl")}</div>${col((s) => `<p class="d-cs-fl">${esc(tr(s.flavor))}</p>`)}</div>
    <div class="d-cs-act">${col((s) => ib({ ic: "arrow-right", label: "openItem", vars: { name: s.name }, cls: "b-ghost wide", attrs: { "data-a": "open", "data-id": s.id } }))}${n > 1 ? ib({ ic: "mix", label: "rollMix", cls: "b-primary lg wide d-cs-mix", attrs: { "data-a": "mix" } }) : ""}</div>`;
  $$(".d-cs-th", d).forEach((t) => t.appendChild(thumb(byId(t.dataset.id), 120)));
  requestAnimationFrame(() => radar($(".d-radar canvas", d), list));
}
// терпеновый радар: 8 осей, неоновые многоугольники с ростом из центра
function radar(cv, list) {
  if (!cv || !cv.isConnected) return;
  const keys = Object.keys(TERPS), N = keys.length;
  const r = cv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
  cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
  const g = cv.getContext("2d"), W = r.width, H = r.height, cx = W / 2, cy = H / 2, R = Math.min(W * 0.3, H * 0.36);
  const ang = (i) => -Math.PI / 2 + (i / N) * Math.PI * 2;
  const pt = (i, v) => [cx + Math.cos(ang(i)) * R * v, cy + Math.sin(ang(i)) * R * v];
  const t0 = performance.now();
  const frame = (now) => {
    if (!cv.isConnected) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    // сетка
    for (let l = 1; l <= 4; l++) {
      g.beginPath();
      for (let i = 0; i <= N; i++) { const [x, y] = pt(i % N, l / 4); i ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.strokeStyle = l === 4 ? "rgba(255,255,255,0.16)" : "rgba(255,255,255,0.07)"; g.lineWidth = 1; g.stroke();
    }
    g.font = `600 ${W < 360 ? 9 : 10}px "JetBrains Mono", monospace`;
    keys.forEach((k, i) => {
      const [x, y] = pt(i, 1);
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(x, y); g.strokeStyle = "rgba(255,255,255,0.07)"; g.stroke();
      // подпись оси: точка цвета терпена + название; не вылезает за край холста
      const txt = TERPS[k][lang].toUpperCase(), tw = g.measureText(txt).width;
      const c = Math.cos(ang(i)), sn = Math.sin(ang(i));
      let [lx, ly] = pt(i, 1.14);
      g.textBaseline = "middle"; g.textAlign = "left";
      let dx, dy, tx, ty;
      if (Math.abs(c) < 0.2) { tx = lx - tw / 2; ty = sn < 0 ? ly - 8 : ly + 10; dx = lx; dy = sn < 0 ? ly + 3 : ly - 1; }
      else if (c > 0) { tx = Math.min(lx + 9, W - 4 - tw); ty = ly + (Math.abs(sn) > 0.3 ? sn * 4 : 0); dx = tx - 7; dy = ty; }
      else { tx = Math.max(4, lx - 9 - tw); ty = ly + (Math.abs(sn) > 0.3 ? sn * 4 : 0); dx = tx + tw + 7; dy = ty; }
      g.fillStyle = TERPS[k].color;
      g.beginPath(); g.arc(dx, dy, 2.5, 0, 7); g.fill();
      g.fillStyle = "rgba(255,255,255,0.8)";
      g.fillText(txt, tx, ty);
    });
    // сорта
    let done = true;
    list.forEach((s, j) => {
      const u = clamp((now - t0 - j * 140) / 760, 0, 1);
      if (u < 1) done = false;
      const e = still ? 1 : 1 + 2.2 * Math.pow(u - 1, 3) + 1.2 * Math.pow(u - 1, 2);  // лёгкий перелёт
      const col = CMPC[j];
      g.beginPath();
      keys.forEach((k, i) => { const [x, y] = pt(i, (0.06 + 0.94 * (s.terps[k] || 0)) * e); i ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.closePath();
      g.fillStyle = col + "22"; g.fill();
      g.shadowColor = col; g.shadowBlur = 14; g.strokeStyle = col; g.lineWidth = 2; g.lineJoin = "round"; g.stroke();
      g.shadowBlur = 0;
      keys.forEach((k, i) => { if (!s.terps[k]) return; const [x, y] = pt(i, (0.06 + 0.94 * s.terps[k]) * e); g.beginPath(); g.arc(x, y, 3, 0, 7); g.fillStyle = col; g.fill(); });
    });
    if (!done) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/* ════════════════ КВИЗ «ПОДБЕРИ ПОД НАСТРОЕНИЕ» ════════════════ */
const QK = ["vibe", "exp", "time", "format"];
// цвет фона на каждом слайде
const QCOL = [["#e5231b", "#7d1510"], ["#ff3427", "#f5a623"], ["#ff7a1a", "#e5231b"], ["#8a8d93", "#7d1510"]];
const VIBES = {
  party: { fx: { euphoric: 1, energetic: 1, social: 0.8, happy: 0.6, giggly: 0.6, aroused: 0.4, creative: 0.2 }, terp: { limonene: 1, terpinolene: 0.9, ocimene: 0.6, pinene: 0.5, caryophyllene: 0.2 }, sat: 72, c: ["#e5231b", "#7d1510"] },
  sunset: { fx: { relaxed: 1, happy: 0.85, euphoric: 0.6, giggly: 0.45, creative: 0.35, social: 0.3 }, terp: { myrcene: 0.8, ocimene: 0.7, limonene: 0.6, linalool: 0.5, caryophyllene: 0.4 }, sat: 50, c: ["#ff7a1a", "#e5231b"] },
  creative: { fx: { creative: 1, focused: 0.85, euphoric: 0.55, energetic: 0.5, happy: 0.3 }, terp: { terpinolene: 1, pinene: 0.9, limonene: 0.7, ocimene: 0.4 }, sat: 75, c: ["#f5a623", "#ff3427"] },
  sleep: { fx: { sleepy: 1, relaxed: 0.9, hungry: 0.35, happy: 0.2 }, terp: { myrcene: 1, linalool: 1, caryophyllene: 0.6, humulene: 0.4 }, sat: 12, c: ["#7d1510", "#8a8d93"] },
  social: { fx: { social: 1, giggly: 0.9, happy: 0.8, euphoric: 0.55, relaxed: 0.3 }, terp: { limonene: 1, ocimene: 0.6, caryophyllene: 0.5, linalool: 0.3 }, sat: 60, c: ["#ff3427", "#f5a623"] },
};
const EXP = { first: { thc: 18, sd: 3, g: 0.3 }, regular: { thc: 22, sd: 3.5, g: 0.5 }, heavy: { thc: 27, sd: 3, g: 0.8 } };
const TIMEQ = { day: { sat: 15 }, evening: { sat: 0 }, night: { sat: -22 } };
const METHOD = { joint: "cone", spliff: "spliff", bong: "bong", edible: "cone", drink: "cone" };
// напиток к сорту: по терпенам сорта, у каждой пары — своё объяснение
export const PAIRINGS = {
  myrcene: [
    ["c-pina", { ru: "Кокос, ананас и мирцен — тело тает, как в гамаке.", en: "Coconut, pineapple and myrcene — the body melts like in a hammock." }],
    ["d-mango", { ru: "Манго и мирцен — старые друзья: сочно и мягко.", en: "Mango and myrcene are old friends: juicy and soft." }],
  ],
  limonene: [
    ["c-mojito", { ru: "Лайм и мята подсвечивают цитрусовый лимонен — настроение вверх.", en: "Lime and mint light up citrusy limonene — mood goes up." }],
    ["d-butterfly", { ru: "Цитрус к цитрусу: лайм к лимонену, а цвет меняется прямо в стакане.", en: "Citrus on citrus: lime meets limonene, and the colour shifts right in the glass." }],
    ["d-cbd", { ru: "Лимонад с КБД смягчает подъём и держит голову ясной.", en: "CBD lemonade softens the lift and keeps the head clear." }],
  ],
  caryophyllene: [
    ["c-margarita", { ru: "Чили и перец рифмуются с пряным кариофилленом.", en: "Chili and pepper rhyme with spicy caryophyllene." }],
    ["d-kombucha", { ru: "Имбирная кислинка к перечному кариофиллену — бодро и пряно.", en: "Ginger tang with peppery caryophyllene — zesty and spicy." }],
    ["c-mule", { ru: "Имбирь и лемонграсс подхватывают пряные ноты кариофиллена.", en: "Ginger and lemongrass pick up caryophyllene’s spicy notes." }],
  ],
  pinene: [
    ["c-mule", { ru: "Лемонграсс и хвоя — свежо, голова ясная.", en: "Lemongrass and pine — fresh, with a clear head." }],
    ["d-cbd", { ru: "Кислый лимонад и хвойный пинен — как глоток леса.", en: "Tart lemonade and piney pinene — a sip of forest." }],
  ],
  linalool: [
    ["d-coco", { ru: "Кокосовая вода и лавандовый линалоол — спокойно, как шум волн.", en: "Coconut water and lavender linalool — calm as the waves." }],
    ["d-thaitea", { ru: "Сливочный тайский чай мягко укутывает цветочный линалоол.", en: "Creamy Thai tea wraps floral linalool in a soft blanket." }],
  ],
  terpinolene: [
    ["c-sunrise", { ru: "Яркие фруктовые слои к свежему терпинолену — заряд до рассвета.", en: "Bright fruity layers for fresh terpinolene — fuel till sunrise." }],
    ["d-butterfly", { ru: "Свежий терпинолен и лайм — холодно и звонко.", en: "Fresh terpinolene with lime — cold and crisp." }],
  ],
  humulene: [
    ["c-chang", { ru: "Хумулен — терпен хмеля. Холодный Chang — очевидная пара.", en: "Humulene is the hop terpene. An ice-cold Chang is the obvious pair." }],
    ["d-kombucha", { ru: "Травяная комбуча к древесному хумулену.", en: "Herbal kombucha for woody humulene." }],
  ],
  ocimene: [
    ["d-coco", { ru: "Сладкие тропики к сладким тропикам — молодой кокос.", en: "Sweet tropics with sweet tropics — a young coconut." }],
    ["c-sunrise", { ru: "Тропический оцимен и апельсин — закат в стакане.", en: "Tropical ocimene and orange — a sunset in a glass." }],
  ],
};
const isAlc = (id) => byId(id)?.cat === "cocktails";

function scoreStrain(s, a) {
  const v = VIBES[a.vibe], ex = EXP[a.exp];
  const w = fxWeights(s);
  const tw = Object.values(v.fx).sort((x, y) => y - x);
  const maxFx = tw.slice(0, 4).reduce((acc, x, i) => acc + x * [1, 0.85, 0.7, 0.55][i], 0);
  const fxHits = Object.entries(w).map(([e, ww]) => [e, ww * (v.fx[e] || 0)]).sort((x, y) => y[1] - x[1]);
  const fx = clamp(fxHits.reduce((acc, [, x]) => acc + x, 0) / maxFx, 0, 1);
  const satT = clamp(v.sat + TIMEQ[a.time].sat, 5, 95);
  const sat = clamp(1 - Math.abs(s.sativa - satT) / 80, 0, 1);
  let thc = Math.exp(-((s.thc - ex.thc) ** 2) / (2 * ex.sd ** 2));
  if (a.exp === "heavy" && s.thc > ex.thc) thc = 1;
  if (a.exp === "first" && s.thc < ex.thc) thc = 1;
  const tsum = Object.values(s.terps).reduce((x, y) => x + y, 0) || 1;
  const terp = clamp(Object.entries(s.terps).reduce((acc, [k, x]) => acc + x * (v.terp[k] || 0), 0) / tsum / 0.75, 0, 1);
  const bonus = (rating(s) - 4.3) * 0.12 + (a.format === "bong" && a.exp !== "first" ? (s.thc - 22) * 0.004 : 0);
  const total = 0.4 * fx + 0.16 * sat + 0.26 * thc + 0.18 * terp + bonus;
  const domTerp = Object.entries(s.terps).sort((x, y) => y[1] * (v.terp[y[0]] || 0.3) - x[1] * (v.terp[x[0]] || 0.3))[0][0];
  return { s, total, fx: fxHits.filter((x) => x[1] > 0).slice(0, 2).map((x) => x[0]), thcFit: thc, domTerp };
}
// цена выбора: чем дальше терпен от главного и чем ниже в списке — тем дороже;
// алкоголь днём — чуть дороже, новичкам — никогда
function pairFor(r, a, used) {
  const preferAlc = a.exp !== "first" && a.time !== "day";
  const terps = Object.entries(r.s.terps).sort((x, y) => y[1] - x[1]).map((x) => x[0]);
  let best = null;
  terps.forEach((t, rank) => (PAIRINGS[t] || []).forEach(([id, why], j) => {
    const it = byId(id);
    if (!it || sold(it) || used.has(id)) return;
    const cost = rank * 2 + j * 0.5 + (isAlc(id) === preferAlc ? 0 : a.exp === "first" ? 50 : 1.5);
    if (!best || cost < best.cost) best = { id, terp: t, why: tr(why), cost };
  }));
  if (best) used.add(best.id);
  return best;
}
export function computeQuiz(a) {
  const ranked = STRAINS.filter((s) => !sold(s)).map((s) => scoreStrain(s, a)).sort((x, y) => y.total - x.total);
  const used = new Set();
  // лидер — по абсолютному скору, остальные — с усиленным отрывом, чтобы проценты не слипались
  const top = ranked[0] ? clamp(100 - (1 - ranked[0].total) * 70, 72, 98) : 0;
  return ranked.slice(0, 3).map((r, i) => ({ ...r, pct: Math.round(i ? clamp(top - (ranked[0].total - r.total) * 100 - i * 2.5, 52, top - i) : top), pair: pairFor(r, a, used) }));
}

const Q = { idx: 0, ans: {}, res: null };
const qText = (i) => DQ().qs[i].t.join(" ");
function quizEl() {
  let d = $("#dQuiz");
  if (d) return d;
  d = el("div", { class: "dq", id: "dQuiz", role: "dialog", "aria-modal": "true" });
  document.body.appendChild(d);
  d.addEventListener("click", onQuizClick);
  // подпись под сеткой ответов (содержимое, не кнопка): ответ под мышью или в фокусе, иначе выбранный.
  // Наведение — только мышью: на таче «наведение» залипает после тапа
  d.addEventListener("pointerover", (e) => { if (e.pointerType !== "mouse") return; const o = e.target.closest(".dq-opt"); if (o) showCap(o); });
  d.addEventListener("pointerout", (e) => { if (e.pointerType !== "mouse") return; const g = e.target.closest(".dq-opts"); if (g && !g.contains(e.relatedTarget)) syncCap(g.closest(".dq-slide")); });
  d.addEventListener("focusin", (e) => { if (e.target.classList?.contains("dq-opt")) showCap(e.target); });
  // после ухода фокуса — в следующей задаче: правка DOM, пока фокус «между» элементами (activeElement = body),
  // включила бы в shell.js возврат фокуса после перерисовки, и Tab не уходил бы из сетки ответов
  d.addEventListener("focusout", (e) => { const g = e.target.closest?.(".dq-opts"); if (g && !g.contains(e.relatedTarget)) setTimeout(() => syncCap(g.closest(".dq-slide"))); });
  // свайп между вопросами
  let sx = null, sy = 0;
  d.addEventListener("touchstart", (e) => { if (e.target.closest(".dq-res")) return; sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  d.addEventListener("touchend", (e) => {
    if (sx == null) return;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; sx = null;
    if (Math.abs(dx) < 50 || Math.abs(dy) > Math.abs(dx)) return;
    if (dx < 0 && Q.ans[QK[Q.idx]]) goQ(Q.idx + 1); else if (dx > 0) goQ(Q.idx - 1);
  });
  addEventListener("keydown", (e) => {
    if (!d.classList.contains("on") || $("#sheet.on") || $("#builder.on")) return;
    const typing = /INPUT|TEXTAREA/.test(document.activeElement?.tagName);
    if (typing) return;
    const inOpts = document.activeElement?.closest?.(".dq-opts");
    // в группе ответов стрелки двигают фокус по плиткам (радиогруппа), вне её — листают вопросы
    if (inOpts && /^Arrow/.test(e.key)) {
      const bs = $$(".dq-opt", inOpts), i = bs.indexOf(document.activeElement), k = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
      e.preventDefault(); bs[(i + k + bs.length) % bs.length].focus(); return;
    }
    if (e.key === "ArrowRight" && Q.ans[QK[Q.idx]]) goQ(Q.idx + 1);
    else if (e.key === "ArrowLeft") goQ(Q.idx - 1);
    else if (/^[1-5]$/.test(e.key) && Q.idx < 4) { const o = $$(".dq-slide")[Q.idx]?.querySelectorAll(".dq-opt")[+e.key - 1]; o && o.click(); }
  });
  return d;
}
function onQuizClick(e) {
  const t = e.target.closest("button, [data-a]");
  if (!t || t.disabled) return;
  if (t.classList.contains("dq-x")) return closeQuiz();
  if (t.classList.contains("dq-opt")) {
    const k = t.dataset.q;
    Q.ans[k] = t.dataset.v;
    $$(`.dq-opt[data-q="${k}"]`).forEach((b) => { b.setAttribute("aria-checked", String(b === t)); b.closest(".dq-o")?.classList.toggle("on", b === t); });
    showCap(t);
    syncNext();
    buzz(12);
    clearTimeout(Q._t);
    Q._t = setTimeout(() => goQ(QK.indexOf(k) + 1), still ? 0 : 520);
    return;
  }
  if (t.classList.contains("dq-prev")) return goQ(Q.idx - 1);
  if (t.classList.contains("dq-next")) { if (Q.ans[QK[Q.idx]]) goQ(Q.idx + 1); else buzz(30); return; }
  const a = t.dataset.a, id = t.dataset.id;
  if (a === "restart") { Q.ans = {}; Q.res = null; renderQuiz(); goQ(0); return; }
  if (a === "menu") { closeQuiz(); $("#sec-flower")?.scrollIntoView({ behavior: still ? "auto" : "smooth" }); return; }
  if (a === "open") return api.openSheet(byId(id));
  if (a === "roll") {
    const ex = EXP[Q.ans.exp] || EXP.regular;
    closeQuiz();
    api.openBuilder({ preset: { strains: [{ id, g: ex.g }], method: METHOD[Q.ans.format] || "cone", size: "ks", sizeAuto: false, paper: "hemp", filter: "crutch", addons: [], toppings: [] }, step: 6 });
    return;
  }
  if (a === "add") {
    const it = byId(id); if (!it || sold(it)) return toast(T("dSoldToast"));
    api.addToCart({ key: it.id, kind: "p", id: it.id, name: it.name, price: it.price });
    toast(fmt(DQ().added, { n: it.name }));
    // уже в заказе: иконка становится галочкой, имя — «В заказе: …»; повторный тап добавит ещё одну
    t.classList.add("done");
    t.querySelector(".ic use")?.setAttribute("href", "#ic-check");
    setLabel(t, "dAdded", { name: it.name });
  }
}
function openQuiz() {
  const d = quizEl();
  if (!Q.res) { Q.idx = 0; }
  renderQuiz();
  d.classList.add("on");
  syncLock();
  goQ(Q.res ? 4 : Q.idx, false);
  requestAnimationFrame(() => $(".dq-x", d)?.focus({ preventScroll: true }));
}
function closeQuiz() { const d = $("#dQuiz"); if (!d) return; d.classList.remove("on"); clearTimeout(Q._t); syncLock(); }
// ответ: большая плитка-иконка (радио) без слов; имя ответа — в aria-label / title / долгом нажатии,
// а название и пояснение — одной подписью под сеткой (.dq-cap), как подпись выбранного в конструкторе
function optHTML(k, v, o, i) {
  const on = Q.ans[k] === v;
  return `<div class="dq-o${on ? " on" : ""}">${ib({ ic: QUIZ[k][v].ic, label: "quizAnswer", vars: { q: qText(i), a: `${o[0]} — ${o[1]}` }, title: `${o[0]} — ${o[1]}`, cls: "b-tile dq-opt", attrs: { role: "radio", "aria-checked": String(on), "data-q": k, "data-v": v } })}</div>`;
}
// подпись под сеткой: дублирует aria-label плитки, поэтому скрыта от скринридера
function showCap(btn) {
  const sl = btn?.closest(".dq-slide"), cap = sl && $(".dq-cap", sl), o = sl && DQ().qs[+sl.dataset.i]?.o[btn.dataset.v];
  if (!cap || !o) return;
  const html = `<b>${o[0]}</b><small>${o[1]}</small>`;
  if (cap.innerHTML !== html) cap.innerHTML = html;
  cap.classList.add("on");
}
function syncCap(sl) {
  const cap = sl && $(".dq-cap", sl);
  if (!cap) return;
  const sel = $(".dq-opt[aria-checked='true']", sl), f = document.activeElement;
  if (f?.classList?.contains("dq-opt") && sl.contains(f)) return showCap(f);
  if (sel) return showCap(sel);
  cap.classList.remove("on"); // текст остаётся до следующего показа: только класс — без лишней правки DOM
}
function renderQuiz() {
  const d = quizEl(), D = DQ();
  d.innerHTML = `<div class="dq-bg" aria-hidden="true"><div class="dq-img"></div><i class="b1"></i><i class="b2"></i><i class="b3"></i></div>
    <div class="dq-top">${ib({ ic: "close", label: "quizClose", cls: "b-ghost dq-x" })}<div class="count mono"><b class="dq-n">01</b> / 04</div><div class="bars dq-bars">${QK.map(() => "<i></i>").join("")}</div></div>
    <div class="dq-track">${D.qs.map((q, i) => `<section class="dq-slide" data-i="${i}"><div class="dq-in"><div class="kicker">${q.k}</div><h2 class="dq-h">${q.t.map((w, j) => (j === q.t.length - 1 ? `<span>${w}</span>` : w)).join("<br>")}</h2><div class="dq-opts n${Object.keys(q.o).length}" role="radiogroup" aria-label="${esc(qText(i))}">${Object.entries(q.o).map(([v, o]) => optHTML(QK[i], v, o, i)).join("")}</div><div class="dq-cap" aria-hidden="true"></div></div></section>`).join("")}<section class="dq-slide dq-res" data-i="4"></section></div>
    <div class="dq-foot">${ib({ ic: "back", label: "quizBack", cls: "b-ghost lg dq-prev" })}<span class="mono dq-sw">${ic("swipe")}${D.swipe}</span>${ib({ ic: "next", label: "quizNext", cls: "b-ghost lg dq-next" })}</div>`;
  $$(".dq-slide", d).forEach((sl) => sl.dataset.i < 4 && syncCap(sl));
  if (Q.res) renderResult();
}
// «дальше» горит красным, когда на вопрос уже ответили
function syncNext() {
  const n = $("#dQuiz .dq-next"); if (!n) return;
  const ok = !!Q.ans[QK[Q.idx]];
  n.classList.toggle("b-primary", ok); n.classList.toggle("b-ghost", !ok);
  n.setAttribute("aria-disabled", String(!ok));
}
function goQ(i, anim = true) {
  const d = quizEl();
  i = clamp(i, 0, 4);
  if (i === 4) {
    if (QK.some((k) => !Q.ans[k])) return;
    Q.res = computeQuiz(Q.ans);
    renderResult();
  }
  // фокус был в уходящем слайде (или пропал вместе с перерисовкой, или на кнопке, которая сейчас скроется) —
  // после переключения ставим его на ответы нового вопроса или на заголовок результата
  const ae = document.activeElement, aeSl = ae?.closest?.(".dq-slide");
  const refocus = d.classList.contains("on") && (!ae || ae === document.body || (aeSl && d.contains(aeSl) && +aeSl.dataset.i !== i)
    || (!!ae.closest?.(".dq-foot") && d.contains(ae) && (i === 4 || (i === 0 && ae.classList.contains("dq-prev")))));
  Q.idx = i;
  const tr_ = $(".dq-track", d);
  tr_.style.transition = anim && !still ? "" : "none";
  tr_.style.transform = `translateX(${-i * 100}%)`;
  void tr_.offsetWidth; tr_.style.transition = "";
  $$(".dq-slide", d).forEach((s, k) => { s.classList.toggle("cur", k === i); s.setAttribute("aria-hidden", k !== i); s.inert = k !== i; });
  // в каждой радиогруппе в Tab попадает выбранная плитка (или первая)
  $$(".dq-opts", d).forEach((g) => { const bs = $$(".dq-opt", g), sel = bs.find((b) => b.getAttribute("aria-checked") === "true") || bs[0]; bs.forEach((b) => (b.tabIndex = b === sel ? 0 : -1)); });
  if (refocus) {
    const sl = $$(".dq-slide", d)[i], to = sl && (i === 4 ? $(".dq-per", sl) : $(".dq-opt[tabindex='0']", sl));
    // preventScroll: иначе браузер «докрутит» слайд-ленту к цели в обход transform
    to?.focus({ preventScroll: true });
  }
  $(".dq-n", d).innerHTML = i < 4 ? "0" + (i + 1) : ic("check");
  $$(".dq-bars i", d).forEach((b, k) => (b.className = k < i ? "done" : k === i ? "on" : ""));
  d.classList.toggle("at-res", i === 4);
  $(".dq-prev", d).classList.toggle("off", i === 0);
  syncNext();
  const c = i === 4 ? VIBES[Q.ans.vibe]?.c || QCOL[0] : QCOL[i];
  const bl = $$(".dq-bg i", d);
  bl[0].style.background = c[0]; bl[1].style.background = c[1]; bl[2].style.background = i % 2 ? c[0] : c[1];
  d.dataset.step = i;
  if (i === 4) { const r = $(".dq-res", d); r.scrollTop = 0; countUp(r); }
}
function ringSVG(pct, col) {
  const R = 26, C = 2 * Math.PI * R;
  return `<svg class="dq-ring" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="${R}" class="trk"/><circle cx="32" cy="32" r="${R}" class="arc" stroke="${col}" style="--c:${C};--o:${C * (1 - pct / 100)}"/></svg>`;
}
// в заказ: иконка + цена цифрами; имя позиции и цена — в aria-label
const addBtn = (it, cls = "") => ib({ ic: "cart-add", label: "dAddItem", vars: { name: it.name, p: it.price }, num: it.price, cur: "฿", cls: "b-ghost dq-add" + (cls ? " " + cls : ""), attrs: { "data-a": "add", "data-id": it.id } });
function renderResult() {
  const box = $("#dQuiz .dq-res");
  if (!box || !Q.res) return;
  const D = DQ(), a = Q.ans, v = VIBES[a.vibe];
  const per = D.persona[a.vibe === "party" && a.time === "day" ? "partyDay" : a.vibe];
  const notes = [a.exp === "first" ? D.first : "", a.format === "edible" ? D.edible : "", a.exp === "first" ? D.nonalc : ""].filter(Boolean);
  // что ответил гость — плашки-иконки (имя ответа в подсказке)
  const chips = QK.map((k, i) => plaque(QUIZ[k][a[k]].ic, D.qs[i].o[a[k]][0])).join("");
  // съедобное / напитки, если выбран такой формат
  let extra = "";
  if (a.format === "edible") {
    const ids = a.exp === "heavy" || a.time === "night" ? ["e-brownie", "e-gummy", "e-cookie"] : ["e-gummy", "e-cookie", "e-brownie"];
    extra = extraRow(D.edT, ids.map(byId).filter((x) => x && !sold(x)).slice(0, 2));
  } else if (a.format === "drink") {
    const ids = [...new Set(Q.res.map((r) => r.pair?.id).filter(Boolean).concat(a.exp === "first" || a.time === "day" ? ["d-cbd", "d-coco"] : ["c-bucket", "c-mojito"]))];
    extra = extraRow(D.drT, ids.map(byId).filter((x) => x && !sold(x)).slice(0, 3));
  }
  box.innerHTML = `<div class="dq-in dq-rin">
    <div class="kicker">${D.yourMatch}</div>
    <h2 class="dq-h dq-per" tabindex="-1" style="--p1:${v.c[0]};--p2:${v.c[1]};--n:${Math.max(6, ...per.slice(0, 2).join(" ").split(/\s+/).map((w) => w.length))}"><span class="dq-g">${per[0]}</span><br><span class="dq-o">${per[1]}</span></h2>
    <p class="dq-lead">${per[2]}</p>
    <div class="dq-ans">${chips}</div>
    ${extra}
    <div class="lbl dq-lbl">${ic("cat-flower")}${a.format === "drink" || a.format === "edible" ? D.alt : D.strT}</div>
    <div class="dq-cards">${Q.res.map((r, i) => resCard(r, i)).join("")}</div>
    ${notes.length ? `<div class="dq-notes">${notes.map((n) => `<p>${ic("idea")}<span>${n}</span></p>`).join("")}</div>` : ""}
    <div class="dq-end">${ib({ ic: "again", label: "quizRetake", cls: "b-ghost lg wide", attrs: { "data-a": "restart" } })}${ib({ ic: "menu", label: "toMenu", cls: "b-ghost lg wide", attrs: { "data-a": "menu" } })}</div>
  </div>`;
  $$(".dq-card", box).forEach((c) => { const s = byId(c.dataset.id); $(".dq-th", c).appendChild(thumb(s, 96)); const p = $(".dq-pth", c); if (p) p.appendChild(thumb(byId(p.dataset.id), 48)); });
  $$(".dq-x-th", box).forEach((t) => t.appendChild(thumb(byId(t.dataset.id), 64)));
  // страховка: если слово всё равно шире колонки — ужимаем кегль по факту
  const h = $(".dq-per", box), wide = h && Math.max(...$$("span", h).map((s) => s.offsetWidth));
  if (h && wide > h.clientWidth) h.style.fontSize = parseFloat(getComputedStyle(h).fontSize) * h.clientWidth / wide * 0.98 + "px";
}
function extraRow(title, items) {
  if (!items.length) return "";
  return `<div class="lbl dq-lbl">${title}</div><div class="dq-extra">${items.map((it) => `<div class="dq-x-it" style="--glow:${glowOf(it)}"><span class="dq-x-th" data-id="${it.id}"></span><span class="dq-x-tx"><b>${esc(it.name)}</b><small>${esc(tr(it.desc).split(/[.!]/)[0])}</small></span>${addBtn(it)}</div>`).join("")}</div>`;
}
function resCard(r, i) {
  const D = DQ(), s = r.s, col = ["#ff3427", "#f5a623", "#e8e9ec"][i];
  const thcLine = fmt(r.thcFit > 0.8 ? (s.thc <= 19 ? D.thcSoft : s.thc >= 26 ? D.thcHard : D.thcMid) : s.thc >= 25 ? D.thcHard : s.thc <= 19 ? D.thcSoft : D.thcMid, { t: s.thc });
  // почему подошёл: эффекты и главный терпен — плашки-иконки, ТГК — строкой
  const why = [...r.fx.map((e) => plaque(EFFECTS[e].ic, EFFECTS[e][lang])), plaque(TERPS[r.domTerp].ic, TERPS[r.domTerp][lang], "dq-terp")].join("");
  const p = r.pair && byId(r.pair.id);
  const open = lbl("openItem", { name: s.name });
  return `<article class="dq-card" data-id="${s.id}" style="--cc:${col};--glow:${glowOf(s)};animation-delay:${200 + i * 120}ms">
    <div class="dq-c-top"><span class="dq-rk">#${i + 1}</span><button type="button" class="dq-th" data-a="open" data-id="${s.id}" aria-label="${esc(open)}" title="${esc(open)}"></button>
      <div class="dq-c-tx"><b>${esc(s.name)}</b><small>${typeIc(s)} ${s.price}฿${T("perG")}</small></div>
      <div class="dq-pct" data-p="${r.pct}">${ringSVG(r.pct, col)}<span><em><b>0</b>%</em><small>${D.match}</small></span></div></div>
    <div class="dq-why" style="--tc:${TERPS[r.domTerp].color}">${why}<span class="dq-thc">${thcLine}</span></div>
    ${p ? `<div class="dq-pair"><span class="dq-pth" data-id="${p.id}"></span><span class="dq-p-tx"><small>${D.drink}</small><b>${esc(p.name)}</b><em>${esc(r.pair.why)}</em></span>${addBtn(p)}</div>` : ""}
    <div class="dq-c-act">${ib({ ic: "roll", label: "rollThis", cls: "b-primary lg wide", attrs: { "data-a": "roll", "data-id": s.id } })}${ib({ ic: "arrow-right", label: "openItem", vars: { name: s.name }, cls: "b-ghost lg", attrs: { "data-a": "open", "data-id": s.id } })}</div>
  </article>`;
}
function countUp(box) {
  $$(".dq-pct", box).forEach((p, i) => {
    const to = +p.dataset.p, b = $("b", p), t0 = performance.now() + 260 + i * 120;
    p.classList.remove("go"); void p.offsetWidth; p.classList.add("go");
    const step = (now) => { const u = clamp((now - t0) / 900, 0, 1); b.textContent = Math.round(to * (1 - Math.pow(1 - u, 3))); if (u < 1) requestAnimationFrame(step); };
    if (still) b.textContent = to; else requestAnimationFrame(step);
  });
}

addEventListener("scroll", () => { const t = $(".d-tray"); if (!t) return; const on = cmp.length > 0 && !$(".d-cs.on") && scrollY > innerHeight * 0.6; if (on !== t.classList.contains("on")) { t.classList.toggle("on", on); t.inert = !on; } }, { passive: true });

/* ════════════════ ЗАПУСК ════════════════ */
function injectAll() {
  const menu = $("#menu");
  if (!menu) return;
  syncRng();
  injectSearchBtn();
  injectHeroBtn();
  const sec = $("#sec-flower");
  if (sec) { injectHits(sec); injectQuizTile(sec); injectFilters(sec); }
  decorateCards(menu);
  applyFilters(false);
}
on("menu:rendered", injectAll);
// правки пульта (в этой или соседней вкладке): пределы фильтра — заново, сетка — заново
on("overrides", () => { if (syncRng()) applyFilters(false); });
onReady(injectAll);
// язык: открытые оверлеи перерисовываем (меню пересоберёт app.js и позовёт menu:rendered)
on("lang", () => {
  if ($("#dSearch")) { labelSearch(); renderResults(); }
  if ($("#dQuiz.on")) { renderQuiz(); goQ(Q.idx, false); }
  if ($(".d-cs.on")) renderCompare();
  syncCmp();
});
// «/» — поиск. Esc закрывает поиск, квиз и сравнение через слои core.js (registerLayer в shell.js)
addEventListener("keydown", (e) => {
  const typing = /INPUT|TEXTAREA/.test(document.activeElement?.tagName);
  if (e.key === "/" && !typing && !document.body.classList.contains("lock") && !$(".dq.on") && !$("#dSearch.on")) { e.preventDefault(); openSearch(); }
}, true);
// открыть шторку из оверлея: шторка (z 51) ляжет поверх, после закрытия вернёмся сюда
Object.assign(api, { openSearch, closeSearch, openQuiz, closeQuiz, openCompare, closeCompare, toggleCompare: toggleCmp, applyFilters, isSoldOut: (id) => sold(byId(id)) });
