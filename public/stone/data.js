// Stone Shop by GTR — каталог.
// Настоящее фото товара: ...ph("<name>") — карточка /stone/img/<name>-card.webp
// и фото-макро <name>-full.webp (их делает scripts/stone-photos.py; товары p-* —
// scripts/stone-product-photos.py).
// photoSimilar: true — на фото похожий сорт, в шторке будет пометка.
// Без фото шишка рисуется процедурно (bud.js), остальное — art.js.
const ph = (n) => ({ photo: `/stone/img/${n}-card.webp`, photoFull: `/stone/img/${n}-full.webp` });
// двуязычное имя товара: геттер name по текущему языку (core.js зовёт setDataLang; на сервере — ru)
let dataLang = "ru";
export const setDataLang = (l) => { dataLang = l === "en" ? "en" : "ru"; };
const nm2 = (ru, en) => (dataLang === "en" ? en : ru);

export const TERPS = {
  myrcene: { ru: "Мирцен", en: "Myrcene", ic: "ic-terp-myrcene", color: "#7bd88f", note: { ru: "манго, земля, расслабление", en: "mango, earthy, body melt" } },
  limonene: { ru: "Лимонен", en: "Limonene", ic: "ic-terp-limonene", color: "#ffe14d", note: { ru: "цитрус, настроение", en: "citrus, mood lift" } },
  caryophyllene: { ru: "Кариофиллен", en: "Caryophyllene", ic: "ic-terp-caryophyllene", color: "#ff8a3d", note: { ru: "перец, специи, антистресс", en: "pepper, spice, calm" } },
  pinene: { ru: "Пинен", en: "Pinene", ic: "ic-terp-pinene", color: "#3ddc97", note: { ru: "хвоя, ясная голова", en: "pine, clear head" } },
  linalool: { ru: "Линалоол", en: "Linalool", ic: "ic-terp-linalool", color: "#c49bff", note: { ru: "лаванда, сон", en: "lavender, sleepy" } },
  terpinolene: { ru: "Терпинолен", en: "Terpinolene", ic: "ic-terp-terpinolene", color: "#4de1ff", note: { ru: "свежесть, энергия", en: "fresh, energetic" } },
  humulene: { ru: "Хумулен", en: "Humulene", ic: "ic-terp-humulene", color: "#c8a26b", note: { ru: "хмель, дерево", en: "hoppy, woody" } },
  ocimene: { ru: "Оцимен", en: "Ocimene", ic: "ic-terp-ocimene", color: "#ff5fa2", note: { ru: "сладкие травы, тропики", en: "sweet herbs, tropical" } },
};

export const EFFECTS = {
  happy: { ru: "Счастье", en: "Happy", e: "😁", ic: "ic-fx-happy" },
  euphoric: { ru: "Эйфория", en: "Euphoric", e: "🚀", ic: "ic-fx-euphoric" },
  relaxed: { ru: "Расслабон", en: "Relaxed", e: "🛋️", ic: "ic-fx-relaxed" },
  sleepy: { ru: "Сон", en: "Sleepy", e: "😴", ic: "ic-fx-sleepy" },
  creative: { ru: "Креатив", en: "Creative", e: "🎨", ic: "ic-fx-creative" },
  focused: { ru: "Фокус", en: "Focused", e: "🎯", ic: "ic-fx-focused" },
  giggly: { ru: "Ха-ха", en: "Giggly", e: "🤣", ic: "ic-fx-giggly" },
  hungry: { ru: "Жор", en: "Munchies", e: "🍕", ic: "ic-fx-hungry" },
  social: { ru: "Болтливость", en: "Social", e: "💬", ic: "ic-fx-social" },
  energetic: { ru: "Энергия", en: "Energetic", e: "⚡", ic: "ic-fx-energetic" },
  aroused: { ru: "Возбуждение", en: "Aroused", e: "🔥", ic: "ic-fx-aroused" },
};

// bud: параметры процедурной шишки
//  g  — базовый цвет чашечек [h,s,l]; purple — доля фиолетового; pistil — цвет рылец
//  frost — плотность трихом 0..1; shape — round | spear | fox; amber — доля янтарных головок
export const STRAINS = [
  {
    id: "thai-stick", name: "Thai Stick", origin: { ru: "Тайский лэндрейс", en: "Thai landrace" },
    type: "sativa", sativa: 95, thc: 19, cbd: 0.4, price: 450,
    terps: { caryophyllene: 0.8, myrcene: 0.6, limonene: 0.45, terpinolene: 0.3 },
    effects: ["energetic", "euphoric", "creative", "social"],
    flavor: { ru: "Лемонграсс, сандал, сладкий ладан", en: "Lemongrass, sandalwood, sweet incense" },
    desc: { ru: "Та самая легенда острова: длинные воздушные колоски, светлое и чистое «головное» действие. Для рассвета на пляже и долгих разговоров.", en: "The island legend: long airy spears and a bright, clean head high. For beach sunrises and endless talks." },
    bud: { g: [96, 42, 42], purple: 0.05, pistil: "#e58a2b", frost: 0.55, shape: "fox", amber: 0.15, seed: 11 },
    mix: "#8db04a", ...ph("thai-stick"), photoSimilar: true,
  },
  {
    id: "gelato-41", name: "Gelato #41", origin: { ru: "Sunset Sherbet × Thin Mint GSC", en: "Sunset Sherbet × Thin Mint GSC" },
    type: "hybrid", sativa: 45, thc: 26, cbd: 0.1, price: 650,
    terps: { caryophyllene: 0.85, limonene: 0.65, myrcene: 0.4, linalool: 0.3 },
    effects: ["euphoric", "relaxed", "happy", "creative"],
    flavor: { ru: "Сливочный шербет, ягоды, лаванда", en: "Creamy sherbet, berries, lavender" },
    desc: { ru: "Плотные шишки в инее с фиолетовыми прожилками. Сначала улыбка до ушей, потом мягкое тело. Топ продаж.", en: "Dense frosted nugs with purple veins. Grin first, soft body later. Best seller." },
    bud: { g: [110, 34, 32], purple: 0.55, pistil: "#f08a3c", frost: 0.92, shape: "round", amber: 0.2, seed: 41 },
    mix: "#6f7d4a", ...ph("gelato-41"), photoSimilar: true,
  },
  {
    id: "zkittlez", name: "Zkittlez", origin: { ru: "Grape Ape × Grapefruit", en: "Grape Ape × Grapefruit" },
    type: "indica", sativa: 30, thc: 22, cbd: 0.2, price: 550,
    terps: { caryophyllene: 0.8, linalool: 0.6, humulene: 0.45, myrcene: 0.3 },
    effects: ["relaxed", "happy", "giggly", "focused"],
    flavor: { ru: "Радуга фруктовых конфет, виноград", en: "Rainbow fruit candy, grape" },
    desc: { ru: "Конфетный аромат, который слышно через банку. Спокойный, но не вырубает.", en: "Candy nose you smell through the jar. Calm without the couch-lock." },
    bud: { g: [104, 38, 36], purple: 0.4, pistil: "#e9783a", frost: 0.8, shape: "round", amber: 0.25, seed: 7 },
    mix: "#7a8a4f", ...ph("zkittlez"), photoSimilar: true,
  },
  {
    id: "og-kush", name: "OG Kush", origin: { ru: "Classic West Coast", en: "Classic West Coast" },
    type: "hybrid", sativa: 45, thc: 23, cbd: 0.3, price: 500,
    terps: { myrcene: 0.8, limonene: 0.6, caryophyllene: 0.55, pinene: 0.25 },
    effects: ["relaxed", "happy", "euphoric", "hungry"],
    flavor: { ru: "Бензин, лимон, хвоя", en: "Gas, lemon, pine" },
    desc: { ru: "Классика, на которой выросли все. Землисто-бензиновый аромат, уверенный сбалансированный эффект.", en: "The classic everyone grew up on. Earthy gas nose, confident balanced high." },
    bud: { g: [94, 46, 36], purple: 0.0, pistil: "#d9822f", frost: 0.82, shape: "round", amber: 0.3, seed: 3 },
    mix: "#7f9a43", ...ph("og-kush"),
  },
  {
    id: "purple-punch", name: "Purple Punch", origin: { ru: "Larry OG × Granddaddy Purple", en: "Larry OG × Granddaddy Purple" },
    type: "indica", sativa: 20, thc: 21, cbd: 0.3, price: 600,
    terps: { caryophyllene: 0.75, limonene: 0.55, pinene: 0.4, myrcene: 0.3 },
    effects: ["sleepy", "relaxed", "hungry", "happy"],
    flavor: { ru: "Виноградный морс, черника, ваниль", en: "Grape punch, blueberry muffin, vanilla" },
    desc: { ru: "Почти чёрно-фиолетовые шишки. Десерт после ужина и путь прямо в гамак.", en: "Near black-purple buds. Dessert after dinner and a straight path to the hammock." },
    bud: { g: [280, 30, 26], purple: 0.9, pistil: "#f2a35a", frost: 0.85, shape: "round", amber: 0.35, seed: 99 },
    mix: "#5d4a63", ...ph("purple-punch"), photoSimilar: true,
  },
  {
    id: "super-lemon-haze", name: "Super Lemon Haze", origin: { ru: "Lemon Skunk × Super Silver Haze", en: "Lemon Skunk × Super Silver Haze" },
    type: "sativa", sativa: 80, thc: 22, cbd: 0.2, price: 550,
    terps: { terpinolene: 0.85, caryophyllene: 0.5, myrcene: 0.4, limonene: 0.35 },
    effects: ["energetic", "happy", "creative", "focused"],
    flavor: { ru: "Лимонная цедра, сорбет", en: "Lemon zest, sorbet" },
    desc: { ru: "Кислотно-лаймовые колоски в сахаре. Как эспрессо, только веселее.", en: "Acid-lime spears coated in sugar. Like espresso, but funnier." },
    bud: { g: [78, 58, 46], purple: 0.0, pistil: "#f3a63c", frost: 0.88, shape: "spear", amber: 0.1, seed: 23 },
    mix: "#a6b84a", ...ph("super-lemon-haze"), photoSimilar: true,
  },
  {
    id: "wedding-cake", name: "Wedding Cake", origin: { ru: "Triangle Kush × Animal Mints", en: "Triangle Kush × Animal Mints" },
    type: "hybrid", sativa: 40, thc: 27, cbd: 0.1, price: 700,
    terps: { caryophyllene: 0.8, limonene: 0.65, myrcene: 0.45, linalool: 0.25 },
    effects: ["relaxed", "euphoric", "happy", "hungry"],
    flavor: { ru: "Ванильная глазурь, перец, тесто", en: "Vanilla frosting, pepper, dough" },
    desc: { ru: "Самая «сахарная» шишка в меню — белая от трихом. Мощный, тягучий эффект. Посмотри под макро.", en: "The sugariest nug on the menu — white with trichomes. Heavy, syrupy high. Check it under macro." },
    bud: { g: [100, 30, 34], purple: 0.25, pistil: "#e0915a", frost: 1.0, shape: "round", amber: 0.25, seed: 77 },
    mix: "#8b9468", ...ph("wedding-cake"),
  },
  {
    id: "blue-dream", name: "Blue Dream", origin: { ru: "Blueberry × Haze", en: "Blueberry × Haze" },
    type: "sativa", sativa: 65, thc: 20, cbd: 0.2, price: 450,
    terps: { myrcene: 0.8, pinene: 0.55, caryophyllene: 0.45, terpinolene: 0.2 },
    effects: ["creative", "happy", "relaxed", "social"],
    flavor: { ru: "Черника, сладкие травы", en: "Blueberry, sweet herbs" },
    desc: { ru: "Мягкий старт дня: голова ясная, тело лёгкое. Идеален для новичков.", en: "Gentle day starter: clear head, light body. Great for first-timers." },
    bud: { g: [118, 30, 38], purple: 0.15, pistil: "#e28d4a", frost: 0.65, shape: "spear", amber: 0.15, seed: 55 },
    mix: "#7c9a63", ...ph("blue-dream"),
  },
  {
    id: "phangan-mango", name: "Phangan Mango", origin: { ru: "Местная селекция GTR", en: "GTR local cut" },
    type: "hybrid", sativa: 55, thc: 21, cbd: 0.5, price: 480,
    terps: { myrcene: 0.9, caryophyllene: 0.5, humulene: 0.4, ocimene: 0.35 },
    effects: ["happy", "relaxed", "giggly", "social"],
    flavor: { ru: "Спелое манго, кокос, гуава", en: "Ripe mango, coconut, guava" },
    desc: { ru: "Выращено на острове. Пахнет как рынок в Тонгсале в полдень. Вкусно в джойнте с розой.", en: "Grown on the island. Smells like Thong Sala market at noon. Lovely with rose in a joint." },
    bud: { g: [86, 50, 40], purple: 0.05, pistil: "#ff8f2e", frost: 0.7, shape: "fox", amber: 0.2, seed: 108 },
    mix: "#97a644", ...ph("mango-dream"), photoSimilar: true,
  },
  {
    id: "gorilla-glue", name: "Gorilla Glue #4", origin: { ru: "Chem’s Sister × Sour Dubb × Chocolate Diesel", en: "Chem’s Sister × Sour Dubb × Chocolate Diesel" },
    type: "hybrid", sativa: 45, thc: 28, cbd: 0.1, price: 600,
    terps: { caryophyllene: 0.9, myrcene: 0.6, limonene: 0.45, humulene: 0.3 },
    effects: ["relaxed", "euphoric", "sleepy", "hungry"],
    flavor: { ru: "Дизель, шоколад, кофе", en: "Diesel, chocolate, coffee" },
    desc: { ru: "Смола липнет к пальцам и ножницам. Сильный — делим на троих.", en: "Resin sticks to fingers and scissors. Strong — share with friends." },
    bud: { g: [92, 40, 34], purple: 0.05, pistil: "#c9763a", frost: 0.98, shape: "round", amber: 0.4, seed: 4 },
    mix: "#7a8a52", ...ph("gorilla-glue"),
  },
  {
    id: "northern-lights", name: "Northern Lights", origin: { ru: "Afghani × Thai", en: "Afghani × Thai" },
    type: "indica", sativa: 10, thc: 18, cbd: 0.5, price: 420,
    terps: { myrcene: 0.9, caryophyllene: 0.5, limonene: 0.35, pinene: 0.25 },
    effects: ["sleepy", "relaxed", "happy", "hungry"],
    flavor: { ru: "Сосна, мёд, специи", en: "Pine, honey, spice" },
    desc: { ru: "Чистая индика, бабушкино одеяло. Перед сном под шум волн.", en: "Pure indica, grandma’s blanket. Before sleep to the sound of waves." },
    bud: { g: [108, 36, 33], purple: 0.2, pistil: "#d98b52", frost: 0.75, shape: "round", amber: 0.45, seed: 61 },
    mix: "#6f8456", ...ph("northern-lights"), photoSimilar: true,
  },
  {
    id: "runtz", name: "Runtz", origin: { ru: "Zkittlez × Gelato", en: "Zkittlez × Gelato" },
    type: "hybrid", sativa: 50, thc: 27, cbd: 0.1, price: 750,
    terps: { caryophyllene: 0.75, limonene: 0.65, myrcene: 0.45, linalool: 0.3 },
    effects: ["euphoric", "giggly", "happy", "aroused"],
    flavor: { ru: "Сладкие тянучки, тропические фрукты", en: "Chewy candy, tropical fruit" },
    desc: { ru: "Самая красивая банка на витрине: фиолетово-лаймовые шишки в инее. Премиум.", en: "Prettiest jar on the shelf: purple-lime frosted nugs. Premium." },
    bud: { g: [92, 44, 38], purple: 0.6, pistil: "#ff9b5c", frost: 0.95, shape: "round", amber: 0.15, seed: 33 },
    mix: "#7d7e57", ...ph("runtz"),
  },
  // Новые сорта с живыми фото: bud подобран под снимок для 3D-макро
  {
    id: "banana-kush", name: "Banana Kush", origin: { ru: "Ghost OG × Skunk Haze", en: "Ghost OG × Skunk Haze" },
    type: "hybrid", sativa: 40, thc: 22, cbd: 0.2, price: 520,
    terps: { limonene: 0.85, myrcene: 0.6, caryophyllene: 0.5, ocimene: 0.2 },
    effects: ["relaxed", "euphoric", "social", "creative"],
    flavor: { ru: "Спелый банан, тропики, капля хвои", en: "Ripe banana, tropical fruit, a drop of pine" },
    desc: { ru: "Медово-рыжие шишки, сплошь в оранжевых рыльцах. Пахнет банановым шейком на пляже, отпускает мягко: тело — в гамак, язык — в разговор.", en: "Honey-orange nugs buried in rusty pistils. Smells like a beach banana shake and lets you down easy: body into the hammock, tongue into the chat." },
    bud: { g: [56, 50, 42], purple: 0.0, pistil: "#d4581a", frost: 0.62, shape: "round", amber: 0.35, seed: 512 },
    mix: "#a48f3e", ...ph("banana-kush"),
  },
  {
    id: "blackberry-kush", name: "Blackberry Kush", origin: { ru: "Blackberry × Afghani", en: "Blackberry × Afghani" },
    type: "indica", sativa: 20, thc: 19, cbd: 0.3, price: 540,
    terps: { caryophyllene: 0.8, limonene: 0.55, myrcene: 0.5, linalool: 0.2 },
    effects: ["sleepy", "relaxed", "hungry", "happy"],
    flavor: { ru: "Ежевичное варенье, гашишная пряность, капля дизеля", en: "Blackberry jam, hashy spice, a drop of diesel" },
    desc: { ru: "Афганская кровь: плотные шишки в густом инее, ягодный нос и тяжёлое, обнимающее тело. Ночной сорт — после него только звёзды и гамак.", en: "Afghani blood: dense nugs in thick frost, a berry nose and a heavy, hugging body. A night strain — after it, just stars and a hammock." },
    bud: { g: [92, 26, 38], purple: 0.12, pistil: "#c98348", frost: 0.95, shape: "round", amber: 0.3, seed: 240 },
    mix: "#76855b", ...ph("blackberry-kush"),
  },
  {
    id: "white-widow-x-og-kush", name: "White Widow × OG Kush", origin: { ru: "White Widow × OG Kush", en: "White Widow × OG Kush" },
    type: "hybrid", sativa: 50, thc: 23, cbd: 0.2, price: 620,
    terps: { myrcene: 0.8, caryophyllene: 0.6, limonene: 0.45, pinene: 0.35 },
    effects: ["euphoric", "social", "creative", "relaxed"],
    flavor: { ru: "Хвоя, бензин, цветочный перец", en: "Pine, gas, floral pepper" },
    desc: { ru: "Две легенды в одной банке: сахарный иней White Widow и бензиновый характер OG Kush. Сначала искрящийся подъём и болтовня, потом мягкая посадка.", en: "Two legends in one jar: White Widow’s sugar frost meets OG Kush’s gassy attitude. Sparkly lift and chatter first, soft landing after." },
    bud: { g: [96, 40, 38], purple: 0.03, pistil: "#cf7a33", frost: 0.88, shape: "round", amber: 0.25, seed: 909 },
    mix: "#7e9450", ...ph("white-widow-x-og-kush"),
  },
];

// Остальные позиции. art — как рисовать карточку в art.js.
export const PRODUCTS = [
  // Пре-роллы
  { id: "pr-moon", cat: "prerolls", name: "Full Moon Cone", price: 390, art: { k: "preroll", paper: "hemp", strains: ["gelato-41", "super-lemon-haze"], top: ["twax"] }, ...ph("p-cone"),
    desc: { ru: "1 г, 50/50 Gelato и Lemon Haze, кольцо кифа. Готов к вечеринке.", en: "1 g, 50/50 Gelato & Lemon Haze, kief ring. Party ready." } },
  { id: "pr-thai", cat: "prerolls", name: "Thai Stick Classic", price: 280, art: { k: "preroll", paper: "rice", strains: ["thai-stick"], top: [] }, ...ph("p-thai-stick"),
    desc: { ru: "0.7 г тайского лэндрейса в рисовой бумаге.", en: "0.7 g Thai landrace in rice paper." } },
  { id: "pr-gold", cat: "prerolls", name: "Golden Runtz King", price: 1200, art: { k: "preroll", paper: "gold", strains: ["runtz"], top: ["gold"] },
    desc: { ru: "1.5 г Runtz, бумага с сусальным золотом 24k, стеклянный типс.", en: "1.5 g Runtz, 24k gold paper, glass tip." } },
  { id: "pr-sleep", cat: "prerolls", name: "Hammock Mini ×3", price: 450, art: { k: "preroll", paper: "brown", strains: ["northern-lights", "purple-punch"], top: [] }, ...ph("p-mini-prerolls"),
    desc: { ru: "Три мини-джойнта по 0.4 г индики. Для заката.", en: "Three 0.4 g indica minis. For sunset." } },

  // Гашиш и концентраты
  { id: "h-morocco", cat: "hash", name: "Moroccan Double Zero", price: 600, unit: "г", art: { k: "hash", c: "#8a5a2b" }, ...ph("p-morocco"),
    desc: { ru: "Мягкий пресс, пряный и сладкий. 0.5–1 г в джойнт поднимет любой сорт.", en: "Soft press, spicy and sweet. 0.5–1 g lifts any joint." } },
  { id: "h-bubble", cat: "hash", name: "Ice-o-lator 6★", price: 900, unit: "г", art: { k: "hash", c: "#c8a46a" }, ...ph("rosin-drop"),
    desc: { ru: "Водный гаш full melt. На гвозде тает в прозрачную янтарную каплю — без копоти и золы.", en: "Full-melt bubble hash. On the nail it melts into a clear amber drop — no soot, no ash." } },
  { id: "h-rosin", cat: "hash", name: "Live Rosin — Gelato", price: 1500, unit: "г", art: { k: "rosin", c: "#f2c14e" }, ...ph("rosin-amber"),
    desc: { ru: "Холодный отжим, без растворителей. Тягучий янтарный джем с искрой — для дэба или «змейки» в джойнт.", en: "Solventless cold cure. A sticky amber jam with sparkle — dab it or snake it in a joint." } },
  { id: "h-badder", cat: "hash", name: "Rosin Badder — Banana Kush", price: 1300, unit: "г", art: { k: "rosin", c: "#ffc93c" }, ...ph("rosin-gold"),
    desc: { ru: "Взбитый розин. Густой, как сливочное масло, легко берётся дэббером — банановые терпены во всей красе.", en: "Whipped rosin. Thick as butter, easy on the dabber — banana terps in full bloom." } },
  { id: "h-kief", cat: "hash", name: "Kief Gold Dust", price: 350, unit: "г", art: { k: "kief", c: "#d9c48a" }, ...ph("kief"),
    desc: { ru: "Сухая пыльца трихом. Золотой песок со дна гриндера — посыпать сверху, классика.", en: "Dry-sift trichome dust. Golden sand from the bottom of the grinder — sprinkle on top, classic." } },

  // Съедобное
  { id: "e-brownie", cat: "edibles", name: "Space Brownie", price: 350, art: { k: "brownie" }, ...ph("p-brownie"),
    desc: { ru: "20 мг ТГК. Ждать 60–90 минут, не доедать вторую!", en: "20 mg THC. Wait 60–90 min, don’t eat a second one!" } },
  { id: "e-gummy", cat: "edibles", name: "Mango Gummies ×5", price: 400, art: { k: "gummy", c: "#ffb000" }, ...ph("p-gummies"),
    desc: { ru: "По 10 мг. Тропический мармелад.", en: "10 mg each. Tropical gummies." } },
  { id: "e-cookie", cat: "edibles", name: "Coconut Moon Cookie", price: 250, art: { k: "cookie" }, ...ph("p-cookie"),
    desc: { ru: "15 мг. Кокос, белый шоколад.", en: "15 mg. Coconut, white chocolate." } },

  // Напитки
  { id: "d-thaitea", cat: "drinks", name: "Thai Iced Tea", price: 90, art: { k: "glass", c: "#e8873a", top: "#f3e4c8", g: "straw" }, ...ph("p-thai-tea"),
    desc: { ru: "Сладкий тайский чай со сгущёнкой.", en: "Sweet Thai tea with condensed milk." } },
  { id: "d-coco", cat: "drinks", name: "Young Coconut", price: 100, art: { k: "coconut" }, ...ph("p-coconut"),
    desc: { ru: "Холодный кокос прямо с пальмы.", en: "Chilled coconut straight from the palm." } },
  { id: "d-mango", cat: "drinks", name: "Mango Smoothie", price: 120, art: { k: "glass", c: "#ffb22e", g: "mango" }, ...ph("p-mango"),
    desc: { ru: "Манго, лёд, лайм. Лучшее от сушняка.", en: "Mango, ice, lime. Best cure for cottonmouth." } },
  { id: "d-cbd", cat: "drinks", name: "CBD Lemonade", price: 180, art: { k: "glass", c: "#d8f06a", g: "leaf" }, ...ph("p-cbd-lemonade"),
    desc: { ru: "Лимонад с 25 мг CBD, базилик.", en: "Lemonade with 25 mg CBD, basil." } },
  { id: "d-butterfly", cat: "drinks", name: "Butterfly Pea Lime", price: 110, art: { k: "glass", c: "#3d5bff", c2: "#b04dff", g: "lime" }, ...ph("p-butterfly-pea"),
    desc: { ru: "Синий чай, который становится фиолетовым от лайма.", en: "Blue tea that turns purple with lime." } },
  { id: "d-kombucha", cat: "drinks", name: "Ginger Kombucha", price: 150, art: { k: "bottle", c: "#e0a24a" }, ...ph("p-kombucha"),
    desc: { ru: "Домашняя комбуча с имбирём.", en: "House kombucha with ginger." } },

  // Алкогольные коктейли
  { id: "c-bucket", cat: "cocktails", name: "Full Moon Bucket", price: 350, art: { k: "bucket", c: "#ff3fa4" }, ...ph("p-bucket"),
    desc: { ru: "Ведро Sangsom + Red Bull + кола. Ритуал острова.", en: "Sangsom + Red Bull + cola in a bucket. Island ritual." } },
  { id: "c-mojito", cat: "cocktails", name: "Mojito", price: 220, art: { k: "glass", c: "#c9f2a0", g: "mint" }, ...ph("p-mojito"),
    desc: { ru: "Ром, лайм, мята, тростниковый сахар.", en: "Rum, lime, mint, cane sugar." } },
  { id: "c-pina", cat: "cocktails", name: "Piña Colada", price: 240, art: { k: "coconut", rum: true }, ...ph("p-pina"),
    desc: { ru: "В кокосе. Ром, ананас, кокосовые сливки.", en: "In a coconut. Rum, pineapple, coconut cream." } },
  { id: "c-mule", cat: "cocktails", name: "Lemongrass Mule", price: 250, art: { k: "mug", c: "#ffe69a" }, ...ph("p-mule"),
    desc: { ru: "Водка, имбирный бир, лемонграсс.", en: "Vodka, ginger beer, lemongrass." } },
  { id: "c-sunrise", cat: "cocktails", name: "Haad Rin Sunrise", price: 230, art: { k: "glass", c: "#ff7a1a", c2: "#ff2e63", g: "orange" }, ...ph("p-sunrise"),
    desc: { ru: "Текила, апельсин, гренадин. Встречаем рассвет.", en: "Tequila, orange, grenadine. Meet the sunrise." } },
  { id: "c-margarita", cat: "cocktails", name: "Spicy Mango Margarita", price: 260, art: { k: "coupe", c: "#ffbe3d", g: "chili" }, ...ph("p-margarita"),
    desc: { ru: "Текила, манго, чили-соль по краю.", en: "Tequila, mango, chili salt rim." } },
  { id: "c-cbdtini", cat: "cocktails", name: "Stoned Espresso Tini", price: 290, art: { k: "coupe", c: "#3b2416", foam: true }, ...ph("p-espresso-tini"),
    desc: { ru: "Водка, эспрессо, кофейный ликёр, капля CBD.", en: "Vodka, espresso, coffee liqueur, a drop of CBD." } },
  { id: "c-chang", cat: "cocktails", name: "Chang Beer", price: 90, art: { k: "bottle", c: "#2f8f3a", beer: true }, ...ph("p-chang"),
    desc: { ru: "Холодное тайское пиво.", en: "Ice-cold Thai beer." } },

  // Табак
  { id: "t-gv", cat: "tobacco", name: "Golden Virginia 30g", price: 450, art: { k: "pouch", c: "#c6a032" }, ...ph("p-golden-virginia"),
    desc: { ru: "Самокруточный табак, мягкий.", en: "Rolling tobacco, smooth." } },
  { id: "t-drum", cat: "tobacco", name: "Drum Original 30g", price: 430, art: { k: "pouch", c: "#2f5fae" }, ...ph("p-shag"),
    desc: { ru: "Самокруточный табак, классика для спливов.", en: "Rolling tobacco, a spliff classic." } },
  { id: "t-cigs", cat: "tobacco", get name() { return nm2("Сигареты", "Cigarettes"); }, price: 160, art: { k: "pack" }, ...ph("p-cigarettes"),
    desc: { ru: "Пачка, уточните марку у бармена.", en: "Pack, ask for brands at the bar." } },
  { id: "t-cigar", cat: "tobacco", name: "Cuban Short Robusto", price: 650, art: { k: "cigar" }, ...ph("p-cigar"),
    desc: { ru: "Короткая сигара на 30 минут.", en: "Short cigar, 30 minutes." } },
  { id: "t-shisha", cat: "tobacco", get name() { return nm2("Кальян", "Shisha"); }, price: 550, art: { k: "shisha" }, ...ph("p-shisha"),
    desc: { ru: "Кальян на чаше, вкус на выбор.", en: "Hookah, flavor of choice." } },

  // Аксессуары
  { id: "a-raw", cat: "gear", name: "RAW King Size + Tips", price: 80, art: { k: "papers", c: "#d2b48c" }, ...ph("p-raw"),
    desc: { ru: "Неотбеленная бумага и фильтры.", en: "Unbleached papers and tips." } },
  { id: "a-grinder", cat: "gear", name: "Grinder 4-part", price: 450, art: { k: "grinder" }, ...ph("p-grinder"),
    desc: { ru: "Алюминиевый гриндер с ловушкой кифа.", en: "Aluminium grinder with kief catcher." } },
  { id: "a-lighter", cat: "gear", name: "Clipper Stone Shop", price: 60, art: { k: "lighter", c: "#e5231b" }, ...ph("p-clipper"),
    desc: { ru: "Фирменная зажигалка.", en: "Branded lighter." } },
  { id: "a-tray", cat: "gear", name: "Rolling Tray Full Moon", price: 390, art: { k: "tray" },
    desc: { ru: "Металлический поднос для скрутки.", en: "Metal rolling tray." } },
  // Бонги к столику (аренда на сессию; цены — заглушки, уточнить у бара)
  { id: "a-bong-beaker", cat: "gear", get name() { return nm2("Бонг-бикер GTR", "GTR Beaker Bong"); }, price: 150, art: { k: "bong", c: "#9fd8ff" }, ...ph("p-bong-beaker"),
    desc: { ru: "Толстое стекло, перколятор-ёлка. Принесём к столику на сессию — чашу забьём сами.", en: "Thick glass, tree perc. Brought to your table for the session — we pack the bowl." } },
  { id: "a-bong-ice", cat: "gear", get name() { return nm2("Айс-бонг GTR", "GTR Ice Bong"); }, price: 180, art: { k: "bong", c: "#bfe8ff", shape: "tube" }, ...ph("p-bong-ice"),
    desc: { ru: "Прямая труба с ловушкой для льда: холодный мягкий дым. Аренда на сессию, лёд в комплекте.", en: "Straight tube with ice notches: cold, smooth hits. Rent for the session, ice included." } },
  { id: "a-bong-perc", cat: "gear", get name() { return nm2("Дабл-перк GTR", "GTR Double Perc"); }, price: 250, art: { k: "bong", c: "#3d6bff" }, ...ph("p-bong-perc"),
    desc: { ru: "Два перколятора — двойная фильтрация, самый мягкий дым в баре. К столику на сессию.", en: "Two percolators — double filtration, the smoothest hit in the bar. To your table for the session." } },
];

export const CATS = [
  { id: "flower", ru: "Шишки", en: "Flower", e: "🌿", ic: "ic-cat-flower" },
  { id: "prerolls", ru: "Пре-роллы", en: "Pre-rolls", e: "🚬", ic: "ic-cat-preroll" },
  { id: "hash", ru: "Гаш и экстракты", en: "Hash & rosin", e: "🟫", ic: "ic-cat-hash" },
  { id: "edibles", ru: "Съедобное", en: "Edibles", e: "🍪", ic: "ic-cat-edible" },
  { id: "drinks", ru: "Напитки", en: "Drinks", e: "🥥", ic: "ic-cat-drink" },
  { id: "cocktails", ru: "Коктейли", en: "Cocktails", e: "🍹", ic: "ic-cat-cocktail" },
  { id: "tobacco", ru: "Табак", en: "Tobacco", e: "🍂", ic: "ic-cat-tobacco" },
  { id: "gear", ru: "Аксессуары", en: "Gear", e: "🧰", ic: "ic-cat-gear" },
];

export const WEIGHTS = [1, 2, 3.5, 5, 7];

// ——— Конструктор джойнта ———
export const METHODS = [
  { id: "cone", ru: "Конус", en: "Cone", ic: "ic-m-cone", d: { ru: "Классический джойнт, расширяется к концу", en: "Classic joint that widens to the tip" }, price: 0 },
  { id: "straight", ru: "Прямой", en: "Straight", ic: "ic-m-straight", d: { ru: "Ровный цилиндр, горит медленно", en: "Even cylinder, slow burn" }, price: 0 },
  { id: "spliff", ru: "Сплиф", en: "Spliff", ic: "ic-m-spliff", d: { ru: "Шишки с табаком, пропорцию выбираешь ты", en: "Weed with tobacco, you pick the ratio" }, price: 20 },
  { id: "blunt", ru: "Блант", en: "Blunt", ic: "ic-m-blunt", d: { ru: "В табачном листе, толстый и долгий", en: "Tobacco leaf wrap, fat and long" }, price: 120 },
  { id: "bong", ru: "Бонг", en: "Bong bowl", ic: "ic-m-bong", d: { ru: "Забиваем чашу, бонг выдадим", en: "We pack a bowl, bong included" }, price: 100 },
];

export const SIZES = [
  { id: "114", name: "1¼", ic: "ic-size-s", cap: 0.6, len: 78, r: 4.2, price: 10 },
  { id: "kss", name: "King Slim", ic: "ic-size-m", cap: 1.0, len: 108, r: 4.6, price: 15 },
  { id: "ks", name: "King Size", ic: "ic-size-l", cap: 1.5, len: 110, r: 5.6, price: 20 },
  { id: "cannon", name: "Cannon", ic: "ic-size-xl", cap: 3.0, len: 135, r: 7.6, price: 40 },
];

// opacity — насколько видно смесь сквозь бумагу; base/fiber — цвета текстуры
export const PAPERS = [
  { id: "hemp", ru: "Конопляная", en: "Hemp", ic: "ic-paper", d: { ru: "Натуральная, нейтральный вкус", en: "Natural, neutral taste" }, base: "#efe6cf", fiber: "#cbbd99", see: 0.18, price: 0 },
  { id: "rice", ru: "Рисовая ультратонкая", en: "Rice ultra-thin", ic: "ic-paper", d: { ru: "Почти невесомая, видно смесь", en: "Almost weightless, see-through" }, base: "#fbfaf6", fiber: "#e4e1d6", see: 0.42, price: 0 },
  { id: "brown", ru: "Неотбеленная", en: "Unbleached brown", ic: "ic-paper", d: { ru: "Как RAW, медленно горит", en: "RAW-style, slow burn" }, base: "#c9a676", fiber: "#a37f50", see: 0.1, price: 0 },
  { id: "mango", ru: "Ароматная: манго", en: "Flavored: mango", ic: "ic-paper", d: { ru: "Сладкий тропический вкус", en: "Sweet tropical taste" }, base: "#ffcf6b", fiber: "#f2a93a", see: 0.15, price: 30 },
  { id: "grape", ru: "Ароматная: виноград", en: "Flavored: grape", ic: "ic-paper", d: { ru: "Фиолетовая, вкус винограда", en: "Purple, grape taste" }, base: "#b88ae0", fiber: "#8e5dc0", see: 0.15, price: 30 },
  { id: "glass", ru: "Целлюлозная «стекло»", en: "Clear cellulose", ic: "ic-paper-glass", d: { ru: "Прозрачная — вся смесь на виду", en: "Transparent — show off the mix" }, base: "#eef7ff", fiber: "#d4e6f5", see: 0.82, price: 40, glass: true },
  { id: "gold", ru: "Сусальное золото 24k", en: "24k gold leaf", ic: "ic-paper-gold", d: { ru: "Для фото и особых ночей", en: "For photos and special nights" }, base: "#e7c05a", fiber: "#b8902c", see: 0.0, price: 450, metal: true },
];

export const WRAPS = [
  { id: "leaf", ru: "Табачный лист", en: "Tobacco leaf", ic: "ic-wrap-leaf", d: { ru: "Натуральный лист, вкус сигары", en: "Natural leaf, cigar taste" }, base: "#6b4527", fiber: "#4a2e18", see: 0, price: 0, leaf: true },
  { id: "hempwrap", ru: "Конопляный wrap", en: "Hemp wrap", ic: "ic-wrap-hemp", d: { ru: "Без табака, мягкий", en: "Tobacco-free, smooth" }, base: "#7d8a4a", fiber: "#58653a", see: 0, price: 40, leaf: true },
];

export const FILTERS = [
  { id: "crutch", ru: "Картонный «W»", en: "Card crutch W", e: "〰️", ic: "ic-f-crutch", d: { ru: "Классика, держит форму", en: "Classic, holds shape" }, price: 0 },
  { id: "spiral", ru: "Спираль", en: "Spiral crutch", e: "🌀", ic: "ic-f-spiral", d: { ru: "Мягкая тяга, легко скрутить", en: "Easy draw, easy roll" }, price: 0 },
  { id: "glass", ru: "Стеклянный типс", en: "Glass tip", e: "🔮", ic: "ic-f-glass", d: { ru: "Холодный дым, многоразовый", en: "Cool smoke, reusable" }, price: 120 },
  { id: "wood", ru: "Деревянный (олива)", en: "Olive wood tip", e: "🪵", ic: "ic-f-wood", d: { ru: "Тёплый на губах, приятный вкус", en: "Warm on lips, nice taste" }, price: 90 },
  { id: "carbon", ru: "Угольный фильтр", en: "Carbon filter", e: "⚫", ic: "ic-f-carbon", d: { ru: "Мягче дым, меньше смол", en: "Smoother smoke, less tar" }, price: 40 },
  { id: "none", ru: "Без фильтра", en: "No filter", e: "🚫", ic: "ic-f-none", d: { ru: "Для хардкора", en: "Hardcore" }, price: 0 },
];

// inside — замешивается внутрь; dot — как рисуется в смеси
export const ADDONS = [
  { id: "kief", ru: "Киф", en: "Kief", ic: "ic-ad-kief", d: { ru: "+сила, сладость", en: "+strength, sweetness" }, price: 150, g: 0.1, thc: 50, dot: { c: "#e7dcae", s: 0.6, n: 140 } },
  { id: "hash", ru: "Марокканский гаш", en: "Moroccan hash", ic: "ic-ad-hash", d: { ru: "Пряность и тело", en: "Spice and body" }, price: 300, g: 0.2, thc: 35, dot: { c: "#6e4422", s: 2.2, n: 40 } },
  { id: "rosin", ru: "Змейка розина", en: "Rosin snake", ic: "ic-ad-rosin", d: { ru: "Медленный прогар, мощь", en: "Slow burn, power" }, price: 400, g: 0.1, thc: 75, rail: "#f2b93b" },
  { id: "resin", ru: "Live resin", en: "Live resin", ic: "ic-ad-resin", d: { ru: "Максимум терпенов", en: "Max terpenes" }, price: 350, g: 0.1, thc: 70, rail: "#ffd66b" },
  { id: "terp", ru: "Терпены «манго»", en: "Mango terps", ic: "ic-ad-terps", d: { ru: "+аромат, без силы", en: "+aroma, no extra THC" }, price: 50, g: 0, thc: 0, dot: { c: "#ffb22e", s: 1.0, n: 20 } },
  { id: "lavender", ru: "Лаванда", en: "Lavender", ic: "ic-ad-lavender", d: { ru: "Расслабление, цветочный дым", en: "Relax, floral smoke" }, price: 40, g: 0.05, thc: 0, dot: { c: "#8f6fd8", s: 1.6, n: 40 } },
  { id: "rose", ru: "Лепестки розы", en: "Rose petals", ic: "ic-ad-rose", d: { ru: "Сладкий аромат", en: "Sweet aroma" }, price: 40, g: 0.05, thc: 0, dot: { c: "#e0446a", s: 2.0, n: 30 } },
  { id: "mint", ru: "Мята", en: "Mint", ic: "ic-ad-mint", d: { ru: "Свежий, холодный дым", en: "Fresh, cool smoke" }, price: 30, g: 0.05, thc: 0, dot: { c: "#4fbf6a", s: 1.6, n: 35 } },
  { id: "damiana", ru: "Дамиана", en: "Damiana", ic: "ic-ad-damiana", d: { ru: "Лёгкая эйфория, афродизиак", en: "Mild euphoria, aphrodisiac" }, price: 50, g: 0.05, thc: 0, dot: { c: "#9aa64a", s: 1.4, n: 40 } },
];

export const TOPPINGS = [
  { id: "twax", ru: "Кольцо кифа (twax)", en: "Kief ring (twax)", e: "✨", ic: "ic-t-twax", d: { ru: "Розин + киф снаружи", en: "Rosin + kief outside" }, price: 250, thc: 6 },
  { id: "rails", ru: "Рельсы розина", en: "Rosin rails", e: "🍯", ic: "ic-t-rails", d: { ru: "Спираль снаружи", en: "Spiral on the outside" }, price: 350, thc: 8 },
  { id: "gold", ru: "Хлопья золота", en: "Gold flakes", e: "🪙", ic: "ic-t-gold", d: { ru: "Блеск под UV", en: "Sparkles under UV" }, price: 200, thc: 0 },
  { id: "glaze", ru: "Глазурь гаш-масла", en: "Hash oil glaze", e: "💧", ic: "ic-t-glaze", d: { ru: "Глянцевый, горит медленно", en: "Glossy, slow burn" }, price: 300, thc: 7 },
  { id: "petals", ru: "Обёртка лепестками", en: "Petal wrap", e: "🌹", ic: "ic-t-petals", d: { ru: "Розовые лепестки, для красоты", en: "Rose petals, for the looks" }, price: 150, thc: 0 },
  { id: "uv", ru: "UV-роспись", en: "UV paint", e: "🌈", ic: "ic-t-uv", d: { ru: "Светится на Full Moon", en: "Glows at Full Moon" }, price: 80, thc: 0 },
];

export const ROLL_FEE = 50;

// ——— icons for UI lookups (GTR sprite /stone/gtr-icons.svg; ui.js ic(id) draws them) ———
// `ic` = full sprite id; `e` = the old emoji, kept as a fallback / for plain-text places (ticket, share text).
// Strength ("altitude") of a joint: index = level 0..4 (names also in core.js L.*.lvl).
export const LEVELS = [
  { id: 0, ru: "Земля", en: "Earth", e: "🌍", ic: "ic-lvl-earth" },
  { id: 1, ru: "Луна", en: "Moon", e: "🌙", ic: "ic-lvl-moon" },
  { id: 2, ru: "Марс", en: "Mars", e: "🔴", ic: "ic-lvl-mars" },
  { id: 3, ru: "Сатурн", en: "Saturn", e: "🪐", ic: "ic-lvl-saturn" },
  { id: 4, ru: "Другая галактика", en: "Another galaxy", e: "🌌", ic: "ic-lvl-galaxy" },
];
// Mood quiz answers (discover.js QK order: vibe, exp, time, format); texts stay in discover.js.
export const QUIZ = {
  vibe: { party: { e: "🪩", ic: "ic-q-party" }, sunset: { e: "🌅", ic: "ic-q-sunset" }, creative: { e: "🎨", ic: "ic-q-creative" }, sleep: { e: "😴", ic: "ic-q-sleep" }, social: { e: "💬", ic: "ic-q-social" } },
  exp: { first: { e: "🌱", ic: "ic-q-first" }, regular: { e: "🌿", ic: "ic-q-regular" }, heavy: { e: "🦍", ic: "ic-q-heavy" } },
  time: { day: { e: "☀️", ic: "ic-q-day" }, evening: { e: "🌇", ic: "ic-q-evening" }, night: { e: "🌕", ic: "ic-q-night" } },
  format: { joint: { e: "🌀", ic: "ic-q-joint" }, spliff: { e: "🚬", ic: "ic-q-spliff" }, bong: { e: "💧", ic: "ic-q-bong" }, edible: { e: "🍪", ic: "ic-q-edible" }, drink: { e: "🍹", ic: "ic-q-drink" } },
};
// Quick-search chips (same order and words as discover.js L.*.dQ); q = the query typed into search.
export const QUICK = [
  { id: "lemon", ru: "лимон", en: "lemon", e: "🍋", ic: "ic-s-lemon" },
  { id: "mango", ru: "манго", en: "mango", e: "🥭", ic: "ic-s-mango" },
  { id: "sleep", ru: "сон", en: "sleep", e: "😴", ic: "ic-s-sleep" },
  { id: "creative", ru: "креатив", en: "creative", e: "🎨", ic: "ic-s-creative" },
  { id: "indica", ru: "индика", en: "indica", e: "🟣", ic: "ic-s-indica" },
  { id: "pinene", ru: "пинен", en: "pinene", e: "🌲", ic: "ic-s-pine" },
  { id: "cocktail", ru: "коктейль", en: "cocktail", e: "🍹", ic: "ic-s-cocktail" },
  { id: "chocolate", ru: "шоколад", en: "chocolate", e: "🍫", ic: "ic-s-chocolate" },
  { id: "relaxed", ru: "расслабон", en: "relaxed", e: "🌊", ic: "ic-s-wave" },
  { id: "rosin", ru: "розин", en: "rosin", e: "🔥", ic: "ic-s-fire" },
];
// Smokers' feelings + side effects (keys of FEEL / COMMUNITY[].feel / .neg).
export const FEEL_IC = {
  focused: "ic-fx-focused", energetic: "ic-fx-energetic", creative: "ic-fx-creative", happy: "ic-fx-happy",
  relaxed: "ic-fx-relaxed", aroused: "ic-fx-aroused", tingly: "ic-fx-tingly", euphoric: "ic-fx-euphoric",
  sleepy: "ic-fx-sleepy", hungry: "ic-fx-hungry", uplifted: "ic-fx-uplifted", talkative: "ic-fx-talkative", giggly: "ic-fx-giggly",
  anxious: "ic-fx-anxious", drymouth: "ic-fx-drymouth", dryeyes: "ic-fx-dryeyes", paranoid: "ic-fx-paranoid",
  headache: "ic-fx-headache", dizzy: "ic-fx-dizzy",
};
// Strain types (colours: stone.css --t-indica / --t-sativa / --t-hybrid).
export const TYPE_IC = { indica: "ic-type-indica", sativa: "ic-type-sativa", hybrid: "ic-type-hybrid" };

// Отзывы сообщества (Leafly — «Untappd для травы»). Цифры: медианный ТГК,
// рейтинг и число отзывов на момент сбора (дек. 2026). Описания пересказаны своими словами.
const F = {
  focused: ["Фокус", "Focused"], energetic: ["Энергия", "Energetic"], creative: ["Креатив", "Creative"], happy: ["Счастье", "Happy"],
  relaxed: ["Расслабон", "Relaxed"], aroused: ["Возбуждение", "Aroused"], tingly: ["Покалывание", "Tingly"], euphoric: ["Эйфория", "Euphoric"],
  sleepy: ["Сон", "Sleepy"], hungry: ["Жор", "Hungry"], uplifted: ["Подъём", "Uplifted"], talkative: ["Болтливость", "Talkative"], giggly: ["Ха-ха", "Giggly"],
  anxious: ["Тревожность", "Anxious"], drymouth: ["Сушняк", "Dry mouth"], dryeyes: ["Сухие глаза", "Dry eyes"], paranoid: ["Паранойя", "Paranoid"],
  headache: ["Головная боль", "Headache"], dizzy: ["Головокружение", "Dizzy"],
};
export const FEEL = F;
export const COMMUNITY = {
  "thai-stick": { url: "https://www.leafly.com/strains/thai", rating: 4.2, reviews: 174, thc: 19, feel: ["focused", "energetic", "creative", "happy"], neg: ["anxious", "drymouth", "dryeyes"],
    flav: { ru: "табак, чай, земля", en: "tobacco, tea, earthy" }, lineage: { ru: "Тайский лэндрейс — предок Haze, Juicy Fruit и Northern Lights", en: "Thai landrace — ancestor of Haze, Juicy Fruit and Northern Lights" },
    say: { ru: "Олдскул: ценят за ясный, бодрый и собранный хай без тяжести в теле.", en: "Old-school: loved for a clear, energizing, focused high with no heavy body." } },
  "gelato-41": { url: "https://www.leafly.com/strains/gelato-41", rating: 4.6, reviews: 297, thc: 21, feel: ["relaxed", "aroused", "tingly", "euphoric"], neg: ["anxious", "paranoid", "drymouth"],
    flav: { ru: "лаванда, перец, цветы", en: "lavender, pepper, flowery" }, lineage: { ru: "Sunset Sherbert × Thin Mint GSC", en: "Sunset Sherbert × Thin Mint GSC" },
    say: { ru: "Сильный: тело тает, голова остаётся почти ясной. Скорее для опытных.", en: "Strong: body melts, head stays mostly clear. Better for experienced smokers." } },
  "zkittlez": { url: "https://www.leafly.com/strains/zkittlez", rating: 4.5, reviews: 1032, thc: 20, feel: ["relaxed", "sleepy", "hungry", "tingly"], neg: ["headache", "drymouth", "dryeyes"],
    flav: { ru: "грейпфрут, виноград, ягоды", en: "grapefruit, grape, berry" }, lineage: { ru: "Grape Ape × Grapefruit (+ секретный третий)", en: "Grape Ape × Grapefruit (+ a secret third)" },
    say: { ru: "Хвалят за конфетный фруктовый вкус и спокойное сонное вечернее настроение.", en: "Praised for its candy-fruit taste and a calm, sleepy evening mood." } },
  "og-kush": { url: "https://www.leafly.com/strains/og-kush", rating: 4.3, reviews: 5700, thc: 25, feel: ["hungry", "relaxed", "sleepy", "euphoric"], neg: ["drymouth", "dryeyes", "dizzy"],
    flav: { ru: "дерево, хвоя, земля", en: "woody, pine, earthy" }, lineage: { ru: "Chemdawg × Hindu Kush", en: "Chemdawg × Hindu Kush" },
    say: { ru: "Классика с запахом бензина и хвои: мощный хай, расслабон и жор.", en: "A classic with a fuel-and-pine nose: strong high, deep relax, munchies." } },
  "purple-punch": { url: "https://www.leafly.com/strains/purple-punch", rating: 4.6, reviews: 1780, thc: 18, feel: ["sleepy", "relaxed", "hungry", "tingly"], neg: ["drymouth", "dryeyes", "dizzy"],
    flav: { ru: "виноград, слива, ягоды", en: "grape, plum, berry" }, lineage: { ru: "Larry OG × Granddaddy Purple", en: "Larry OG × Granddaddy Purple" },
    say: { ru: "Десертный сорт со вкусом виноградных конфет — после ужина и спать.", en: "A grape-candy dessert strain — after dinner and off to sleep." } },
  "super-lemon-haze": { url: "https://www.leafly.com/strains/super-lemon-haze", rating: 4.4, reviews: 2576, thc: 19, feel: ["energetic", "focused", "uplifted", "creative"], neg: ["anxious", "drymouth", "dryeyes"],
    flav: { ru: "лимон, цитрус, лайм", en: "lemon, citrus, lime" }, lineage: { ru: "Lemon Skunk × Super Silver Haze · дважды Cannabis Cup", en: "Lemon Skunk × Super Silver Haze · 2× Cannabis Cup" },
    say: { ru: "Кисло-сладкий лимон для дня: энергия и фокус. В больших дозах может нервировать.", en: "Sweet-and-sour lemon for daytime energy and focus. Can get edgy in big doses." } },
  "wedding-cake": { url: "https://www.leafly.com/strains/wedding-cake", rating: 4.5, reviews: 2715, thc: 24, feel: ["relaxed", "aroused", "hungry", "happy"], neg: ["anxious", "dizzy", "drymouth"],
    flav: { ru: "ваниль, перец, сливочное масло", en: "vanilla, pepper, butter" }, lineage: { ru: "Triangle Kush × Animal Mints (в Канаде — Pink Cookies)", en: "Triangle Kush × Animal Mints (Pink Cookies in Canada)" },
    say: { ru: "Мощный, с уклоном в индику, вкус ванили с перцем. Успокаивает и тело, и голову.", en: "Strong and indica-leaning with a vanilla-pepper taste. Calms body and mind." } },
  "blue-dream": { url: "https://www.leafly.com/strains/blue-dream", rating: 4.3, reviews: 14949, thc: 21, feel: ["creative", "euphoric", "happy", "uplifted"], neg: ["drymouth", "dryeyes", "dizzy"],
    flav: { ru: "ягоды, черника, сладость", en: "berry, blueberry, sweet" }, lineage: { ru: "Blueberry × Haze", en: "Blueberry × Haze" },
    say: { ru: "Самый обсуждаемый сорт: ровный хай, который нравится и новичкам, и бывалым.", en: "The most-reviewed strain: a balanced high both rookies and veterans enjoy." } },
  "gorilla-glue": { url: "https://www.leafly.com/strains/original-glue", rating: 4.6, reviews: 5564, thc: 20, feel: ["relaxed", "sleepy", "hungry", "euphoric"], neg: ["drymouth", "dryeyes", "anxious"],
    flav: { ru: "резкий, земля, хвоя", en: "pungent, earthy, pine" }, lineage: { ru: "Chem’s Sister × Sour Dubb × Chocolate Diesel · теперь GG4 / Original Glue", en: "Chem’s Sister × Sour Dubb × Chocolate Diesel · now GG4 / Original Glue" },
    say: { ru: "Очень смолистый и пахучий, тяжёлый счастливый хай — прилипаешь к дивану.", en: "Super resinous and pungent, a heavy happy high that glues you to the couch." } },
  "northern-lights": { url: "https://www.leafly.com/strains/northern-lights", rating: 4.4, reviews: 3841, thc: 18, feel: ["sleepy", "relaxed", "hungry", "euphoric"], neg: ["drymouth", "dryeyes", "dizzy"],
    flav: { ru: "хвоя, земля, дерево", en: "pine, earthy, woody" }, lineage: { ru: "Afghani × Thai", en: "Afghani × Thai" },
    say: { ru: "Классическая индика с мягким сладко-пряным дымом — для мышц и сна.", en: "A classic indica with smooth sweet-spicy smoke — for muscles and sleep." } },
  "runtz": { url: "https://www.leafly.com/strains/runtz", rating: 4.6, reviews: 1142, thc: 21, feel: ["talkative", "giggly", "relaxed", "happy"], neg: ["anxious", "drymouth", "headache"],
    flav: { ru: "фрукты, абрикос, сладость", en: "tree fruit, apricot, sweet" }, lineage: { ru: "Zkittlez × Gelato · Strain of the Year 2020", en: "Zkittlez × Gelato · Strain of the Year 2020" },
    say: { ru: "Сливочно-фруктовый конфетный дым и смешливый, болтливый хай.", en: "Creamy, fruity candy smoke and a giggly, chatty high." } },
  "phangan-mango": { url: "https://www.leafly.com/strains/mango-kush", rating: 4.2, reviews: 1302, thc: 21, ref: "Mango Kush", feel: ["giggly", "hungry", "happy", "talkative"], neg: ["drymouth", "dryeyes", "dizzy"],
    flav: { ru: "манго, тропики, сладость", en: "mango, tropical, sweet" }, lineage: { ru: "Mango × Hindu Kush (наша местная линия)", en: "Mango × Hindu Kush (our local line)" },
    say: { ru: "Пахнет спелым манго с ноткой банана на кушевой базе. Весёлый, болтливый хай с жором.", en: "Ripe mango with a hint of banana on a kush base. Cheerful, chatty, munchy high." } },
  "banana-kush": { url: "https://www.leafly.com/strains/banana-kush", rating: 4.3, reviews: 1295, thc: 21, feel: ["relaxed", "euphoric", "talkative"], neg: ["drymouth", "dryeyes", "headache"],
    flav: { ru: "фрукты, тропики, сладость", en: "tree fruit, tropical, sweet" }, lineage: { ru: "Ghost OG × Skunk Haze · потомки: Strawberry Banana, Tropicana Banana", en: "Ghost OG × Skunk Haze · offspring: Strawberry Banana, Tropicana Banana" },
    say: { ru: "Сладкий тропический банан с хвойным краем; хвалят за спокойный расслабон, после которого тянет болтать и творить.", en: "Sweet tropical banana with a piney edge; praised for calm relaxation that still leaves you chatty and creative." } },
  "blackberry-kush": { url: "https://www.leafly.com/strains/blackberry-kush", rating: 4.2, reviews: 2068, thc: 17, feel: ["sleepy", "relaxed", "hungry"], neg: ["drymouth", "dryeyes", "headache"],
    flav: { ru: "ягоды, сладость, земля", en: "berry, sweet, earthy" }, lineage: { ru: "Blackberry × Afghani", en: "Blackberry × Afghani" },
    say: { ru: "Ягоды с гашишно-топливным оттенком и мощное тело — берут для сна и когда всё ноет.", en: "Berries with a hashy, fuel-like edge and a strong body high — people pick it for sleep and aches." } },
  "white-widow-x-og-kush": { url: "https://www.leafly.com/strains/white-widow", rating: 4.3, reviews: 4664, thc: 15, ref: "White Widow", feel: ["euphoric", "uplifted", "talkative"], neg: ["drymouth", "dryeyes", "dizzy"],
    flav: { ru: "земля, дерево, цветы", en: "earthy, woody, flowery" }, lineage: { ru: "White Widow (южноамериканская сатива × южноиндийская индика, Нидерланды 90-х) × OG Kush", en: "White Widow (South American sativa × South Indian indica, 90s Netherlands) × OG Kush" },
    say: { ru: "У White Widow ценят быструю волну эйфории и энергии, болтливость и креатив; OG в кроссе добавляет тела.", en: "White Widow is loved for a quick rush of euphoria and energy, chattiness and creativity; the OG side adds body." } },
};
