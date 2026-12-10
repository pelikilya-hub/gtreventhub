/* ui.js — GTR icons + icon-only chamfered buttons for Stone Shop (public/stone/)
   ===========================================================================
   Owner rules this module enforces (docs/stone-icons-buttons.md, approved button mock):
   • Buttons carry NO words: an icon, or an icon + a language-neutral number (450 ฿, 1.5, ×2).
   • The action's name lives only in aria-label (screen readers) + title (desktop hover), both
     taken from T("lbl.*") and rewritten when the language switches.
   • Touch has no hover: a long-press (450 ms) shows that name in a tip and swallows the click.
   • Nothing is round: every .b button has the GTR 45° chamfer (styles in buttons.css).

   Loaded first in index.html (<script type="module" src="/stone/ui.js">); any module may also
   `import { ic, ib, … } from "./ui.js"` — it is evaluated once. Imports core.js only; core.js
   must never import ui.js (data.js stays Node-importable for src/gtr/stone-prices.ts).

   SPRITE  /stone/gtr-icons.svg (226 <symbol id="ic-…">). Fetched once at start-up and inlined
   as a hidden <svg id="gtr-sprite"> at the top of <body>, so <use href="#ic-…"> resolves in the
   page (icons drawn before it arrives fill in by themselves). Offline: sw.js must precache
   "/stone/gtr-icons.svg" (CORE list); index.html also preloads it. If the fetch fails the
   module retries on the next "online" event; icons stay blank meanwhile (aria-labels still work).

   API (all exported)
     ic(id, cls?)                 -> '<svg class="ic …" aria-hidden="true" focusable="false"><use href="#ic-…"/></svg>'
                                     id with or without the "ic-" prefix ("close" == "ic-close").
     icEl(id, cls?)               -> the same as an SVGElement.
     ib(opts)                     -> '<button class="b b-ic …" aria-label title data-lbl>…</button>' (HTML string)
     ibEl(opts)                   -> the same as an HTMLButtonElement.
        opts = { ic, icOn, label, labelOn, text, vars, title, cls, attrs, id, num, cur, count,
                 badge, pressed, disabled, busy, type }
          ic       sprite id of the icon.
          icOn     second icon for a two-state toggle: adds .b-toggle; ic shows while
                   aria-pressed="false", icOn while "true" (sound off/on, heart, pause/play).
          label    lbl key ("close" or "lbl.close") -> T("lbl.close"); kept in data-lbl so
                   relabel() re-translates it. A string that is not a known key is used as is.
          labelOn  lbl key used instead of label while aria-pressed="true".
          text     literal, already-localized name (strain name …); not re-translated.
          vars     { n: 3 } -> fills "{n}" in the label; stored in data-lbl-vars.
          title    false = no title attribute; a string = a different (shorter) title key/text.
          cls      extra classes: variant + size, e.g. "b-ghost", "b-primary lg", "b-chip",
                   "b-glass", "b-danger", "b-fab", "b-tile", "wide". b-ic / b-ic-num is added
                   automatically unless cls already names a shape (b-chip, b-tile, b-fab, …).
          attrs    { "data-go": "menu", "aria-controls": "x" } — escaped; true = bare attribute,
                   false / null / undefined = skipped.
          num      number shown after the icon in <span class="b-num"> (must be language-neutral:
                   digits and ฿ % × ≈ + − . , / – only; letters log a console warning).
          cur      unit glyph inside .b-num, smaller: <span class="b-cur">฿</span>.
          count    chip count -> <span class="b-n">13</span> (.b-chip).
          badge    corner badge -> <span class="b-badge" data-n="3">3</span>; 0 hides it.
          pressed  true/false -> aria-pressed (toggle). Omit for plain buttons.
          disabled true -> disabled.   busy: true -> aria-busy="true" (scan animation).
     lbl(key, vars?)              -> translated name: T("lbl."+key) with {var} filled in.
     hasLbl(key)                  -> true if lbl.key exists in RU or EN.
     setLabel(node, keyOrText, vars?)   set/replace a control's name (aria-label + title).
     setPressed(node, on)         -> aria-pressed + re-applies labelOn/label.
     setNum(node, num, cur?)      -> updates/creates .b-num.
     setBadge(node, n)            -> updates/creates .b-badge (0 hides).
     relabel(root = document)     re-translates every [data-lbl] under root (runs on "lang").
     showTip(node, text?, ms?) / hideTip()   the long-press bubble, usable from code too.
     loadSprite() -> Promise<boolean>;  hasIcon(id) -> boolean (after the sprite is in).
     SPRITE_URL, LONG_PRESS_MS

   EXAMPLE
     import { ib, ic, setBadge } from "./ui.js";
     head.insertAdjacentHTML("beforeend",
       ib({ ic: "close", label: "close", cls: "b-ghost", id: "shX" }) +
       ib({ ic: "cart-add", label: "addToOrder", vars: { p: 450 }, num: 450, cur: "฿", cls: "b-primary lg" }) +
       ib({ ic: "sound-off", icOn: "sound-on", label: "soundOff", labelOn: "soundOn", pressed: sfxOn, cls: "b-ghost" }));
     setBadge($("#cartBtn"), 3);

   LONG-PRESS TIP  Global, nothing to wire: any touch/pen press on `.b[aria-label]` or
   `[data-tip]` (text = aria-label, else data-tip, else title) held 450 ms without moving >10 px
   shows ONE fixed bubble (.b-tip.is-fixed, appended to <body>) above the control — below it when
   there is no room — clamped 8 px inside the viewport; it hides after 1.6 s. The click that
   follows the release is swallowed (capture phase on window) so the button does not fire.
   Opt out per element with data-tip="off". Mouse presses are ignored (title covers hover).
   ======================================================================================== */
import { L, T, esc, extendLang, on } from "./core.js";

export const SPRITE_URL = "/stone/gtr-icons.svg";
export const LONG_PRESS_MS = 450;

// ——— accessible names (lbl.*) for every control in docs/stone-icons-buttons.md ———
// Short imperative names, the same in aria-label and title. "{x}" placeholders are filled by vars.
extendLang({
  ru: {
    // generic
    "lbl.close": "Закрыть", "lbl.back": "Назад", "lbl.next": "Дальше", "lbl.prev": "Назад",
    "lbl.open": "Открыть", "lbl.openItem": "Открыть: {name}", "lbl.clear": "Очистить", "lbl.remove": "Убрать",
    "lbl.delete": "Удалить", "lbl.cancel": "Отмена", "lbl.save": "Сохранить", "lbl.done": "Готово",
    "lbl.retry": "Повторить", "lbl.reset": "Сбросить", "lbl.edit": "Изменить", "lbl.copy": "Копировать",
    "lbl.share": "Поделиться", "lbl.info": "Подробнее", "lbl.more": "Ещё", "lbl.ok": "Хорошо",
    // header
    "lbl.logo": "Stone Shop by GTR — наверх", "lbl.lang": "Язык: переключить на English",
    "lbl.soundOn": "Звук включён — выключить", "lbl.soundOff": "Звук выключен — включить",
    "lbl.cart": "Заказ, позиций: {n}", "lbl.cartEmpty": "Заказ пуст", "lbl.table": "Стол {n}",
    // deck (hero slides)
    "lbl.slidePrev": "Предыдущий слайд", "lbl.slideNext": "Следующий слайд",
    "lbl.menu": "Меню", "lbl.roll": "Скрутить джойнт", "lbl.quiz": "Подбери под настроение",
    "lbl.macro": "Макро: рассмотреть шишку", "lbl.openStrain": "Открыть сорт", "lbl.hitOfWeek": "Сорт недели",
    // menu, categories, filters
    "lbl.search": "Поиск", "lbl.searchHint": "Поиск: сорт, вкус, эффект, терпен",
    "lbl.category": "Раздел: {name}", "lbl.scrollPrev": "Прокрутить назад", "lbl.scrollNext": "Прокрутить вперёд",
    "lbl.hits": "Хиты", "lbl.add1g": "Добавить 1 г в заказ", "lbl.addItem": "Добавить в заказ: {name}",
    "lbl.addToOrder": "В заказ за {p} ฿", "lbl.addOne": "Добавить в заказ", "lbl.soldOut": "Закончилось",
    "lbl.typeAll": "Все типы", "lbl.typeIndica": "Индика", "lbl.typeSativa": "Сатива", "lbl.typeHybrid": "Гибрид",
    "lbl.effect": "{name}: сортов {n}", "lbl.effectsMore": "Ещё эффекты",
    "lbl.thcPrice": "Фильтр: ТГК и цена", "lbl.thcPriceOn": "Фильтр: ТГК и цена, задано: {n}",
    "lbl.sortRating": "Сортировать по рейтингу", "lbl.sortThc": "Сортировать по ТГК",
    "lbl.sortPrice": "Сортировать по цене", "lbl.sortName": "Сортировать по алфавиту",
    "lbl.thcMin": "ТГК, от", "lbl.thcMax": "ТГК, до", "lbl.priceMin": "Цена за грамм, от", "lbl.priceMax": "Цена за грамм, до",
    "lbl.resetFilters": "Сбросить фильтры", "lbl.found": "Найдено {n} из {t}",
    "lbl.compare": "Добавить к сравнению", "lbl.comparing": "В сравнении — убрать",
    "lbl.fab": "Скрутить джойнт",
    // product sheet
    "lbl.tabPhoto": "Фото", "lbl.tab3d": "3D-макро", "lbl.photoOpen": "Открыть фото во весь экран",
    "lbl.photoPrev": "Предыдущее фото", "lbl.photoNext": "Следующее фото",
    "lbl.leafly": "Leafly — откроется в новой вкладке", "lbl.weight": "Вес {g} г",
    "lbl.intoJoint": "В джойнт", "lbl.similar": "Похожие сорта", "lbl.lineage": "Происхождение",
    // macro
    "lbl.modePhoto": "Фото — живой снимок", "lbl.mode3d": "3D-макро — бесконечный зум",
    "lbl.zoom": "Зум макро", "lbl.zoomIn": "Приблизить", "lbl.zoomOut": "Отдалить",
    "lbl.lampStudio": "Свет: студия", "lbl.lampUv": "Свет: UV Full Moon", "lbl.lampSun": "Свет: солнце",
    // search
    "lbl.searchClear": "Очистить строку", "lbl.searchClose": "Закрыть поиск",
    "lbl.quick": "Быстрый поиск: {q}", "lbl.recent": "Искать снова: {q}", "lbl.recentClear": "Очистить недавние",
    // quiz
    "lbl.quizClose": "Закрыть квиз", "lbl.quizBack": "Предыдущий вопрос", "lbl.quizNext": "Следующий вопрос",
    "lbl.quizAnswer": "{q}: {a}", "lbl.quizRetake": "Пройти заново", "lbl.toMenu": "В меню",
    "lbl.rollThis": "Скрутить из этого сорта", "lbl.drinkPair": "Добавить напиток к сорту",
    "lbl.rank": "Место {n}: {name}",
    // compare
    "lbl.cmpSlot": "Сравнение, место {n}", "lbl.cmpSlotEmpty": "Свободное место для сравнения",
    "lbl.cmpOpen": "Сравнить сорта", "lbl.cmpClear": "Очистить сравнение", "lbl.cmpClose": "Закрыть сравнение",
    "lbl.cmpRemove": "Убрать из сравнения: {name}", "lbl.rollMix": "Скрутить микс",
    // builder
    "lbl.builderClose": "Закрыть конструктор", "lbl.builderReset": "Начать заново",
    "lbl.stepPrev": "Предыдущий шаг", "lbl.stepNext": "Следующий шаг", "lbl.rollIt": "Скрутить!",
    "lbl.step": "Шаг {n}: {name}",
    "lbl.stepStrains": "Сорта", "lbl.stepMethod": "Способ", "lbl.stepPaper": "Бумага", "lbl.stepFilter": "Фильтр",
    "lbl.stepAddons": "Добавки", "lbl.stepToppings": "Топпинги", "lbl.stepRoll": "Скрутка",
    "lbl.preset": "Рецепт бармена: {name}", "lbl.myRecipe": "Мой рецепт: {name}", "lbl.recipeDelete": "Удалить рецепт",
    "lbl.strainAdd": "Добавить сорт: {name}", "lbl.strainRemove": "Убрать сорт: {name}",
    "lbl.grams": "{name} — граммы", "lbl.gramsLess": "Меньше на 0.1 г", "lbl.gramsMore": "Больше на 0.1 г",
    "lbl.method": "Способ: {name}", "lbl.size": "Размер: {name}", "lbl.tobacco": "Доля табака",
    "lbl.paper": "Бумага: {name}", "lbl.wrap": "Обёртка: {name}", "lbl.filter": "Фильтр: {name}",
    "lbl.addon": "Добавка: {name}", "lbl.topping": "Топпинг: {name}", "lbl.level": "Сила: {name}",
    // roll stage + result
    "lbl.skip": "Пропустить", "lbl.tapAsh": "Стряхнуть пепел", "lbl.light": "Поджечь", "lbl.puff": "Затяжка",
    "lbl.rollAgain": "Скрутить ещё раз", "lbl.rollEdit": "Изменить рецепт",
    "lbl.poster": "Карточка-постер", "lbl.saveRecipe": "Сохранить рецепт", "lbl.savedRecipe": "В моих рецептах — убрать",
    "lbl.copyRecipe": "Скопировать рецепт", "lbl.download": "Скачать PNG", "lbl.posterClose": "Закрыть карточку",
    // cart, ticket, bartender
    "lbl.cartClose": "Закрыть заказ", "lbl.qtyMinus": "Убрать одну", "lbl.qtyPlus": "Добавить ещё",
    "lbl.lineRemove": "Убрать из заказа: {name}", "lbl.tableField": "Номер столика или имя",
    "lbl.placeOrder": "Оформить заказ", "lbl.sending": "Отправляем…", "lbl.ticketDone": "Готово, закрыть чек",
    "lbl.callBartender": "Позвать бармена", "lbl.calling": "Зовём бармена…",
    "lbl.callCooldown": "Бармен уже идёт. Ещё раз — через {s} с",
    // TV mode (#tv) — incl. local music (file stays on this device)
    "lbl.tvPrev": "Предыдущий слайд", "lbl.tvNext": "Следующий слайд", "lbl.tvPause": "Пауза", "lbl.tvPlay": "Продолжить показ",
    "lbl.tvFullscreen": "Во весь экран", "lbl.tvFullscreenExit": "Выйти из полноэкранного режима",
    "lbl.tvLang": "Язык экрана: {v}", "lbl.tvLangAuto": "авто", "lbl.tvExit": "Выйти из ТВ-режима",
    "lbl.tvMusicPick": "Выбрать музыку на этом устройстве", "lbl.tvMusicPlay": "Включить музыку",
    "lbl.tvMusicStop": "Остановить музыку", "lbl.tvMusicClear": "Удалить музыку с этого устройства",
    "lbl.tvMusicStart": "Нажмите, чтобы включить музыку", "lbl.tvMusicVol": "Громкость музыки",
    // staff console (#staff)
    "lbl.staffClose": "Закрыть пульт", "lbl.digit": "Цифра {n}", "lbl.backspace": "Стереть цифру",
    "lbl.lock": "Заблокировать пульт", "lbl.staffSearch": "Поиск по названию",
    "lbl.fltAll": "Все позиции", "lbl.fltCat": "Только: {name}", "lbl.fltSoldOut": "Нет в наличии", "lbl.fltEdited": "Изменённые",
    "lbl.price": "{name} — цена", "lbl.inStock": "В наличии — отметить «закончилось»", "lbl.outStock": "Закончилось — вернуть в наличие",
    "lbl.hit": "Хит недели", "lbl.hitOn": "Хит недели — снять", "lbl.revert": "Вернуть как было",
    "lbl.export": "Экспорт JSON", "lbl.import": "Импорт JSON", "lbl.resetAll": "Сбросить все правки",
    "lbl.changePin": "Сменить PIN", "lbl.tvMode": "ТВ-режим", "lbl.qrMode": "QR на столы",
    "lbl.downloadJson": "Скачать .json", "lbl.pickFile": "Выбрать файл", "lbl.replace": "Заменить правки",
    "lbl.confirmReset": "Да, сбросить", "lbl.savePin": "Сохранить PIN", "lbl.dialogClose": "Закрыть окно",
    "lbl.pinCur": "Текущий PIN", "lbl.pinNew": "Новый PIN", "lbl.pinRep": "Новый PIN ещё раз",
    // QR: guest table + print page (#qr)
    "lbl.tableNum": "Номер стола", "lbl.tableSave": "Сохранить стол", "lbl.notMyTable": "Это не мой стол",
    "lbl.tablesFrom": "Первый стол", "lbl.tablesTo": "Последний стол",
    "lbl.styleNight": "Стиль: ночь", "lbl.styleLight": "Стиль: светлый, экономит чернила",
    "lbl.print": "Печать", "lbl.qrClose": "Закрыть печать QR",
    // system
    "lbl.skipToMenu": "Перейти к меню", "lbl.offline": "Нет сети", "lbl.install": "Установить на экран",
  },
  en: {
    "lbl.close": "Close", "lbl.back": "Back", "lbl.next": "Next", "lbl.prev": "Back",
    "lbl.open": "Open", "lbl.openItem": "Open: {name}", "lbl.clear": "Clear", "lbl.remove": "Remove",
    "lbl.delete": "Delete", "lbl.cancel": "Cancel", "lbl.save": "Save", "lbl.done": "Done",
    "lbl.retry": "Retry", "lbl.reset": "Reset", "lbl.edit": "Edit", "lbl.copy": "Copy",
    "lbl.share": "Share", "lbl.info": "More info", "lbl.more": "More", "lbl.ok": "OK",
    "lbl.logo": "Stone Shop by GTR — to the top", "lbl.lang": "Language: switch to Русский",
    "lbl.soundOn": "Sound on — mute", "lbl.soundOff": "Sound off — unmute",
    "lbl.cart": "Order, items: {n}", "lbl.cartEmpty": "Order is empty", "lbl.table": "Table {n}",
    "lbl.slidePrev": "Previous slide", "lbl.slideNext": "Next slide",
    "lbl.menu": "Menu", "lbl.roll": "Roll a joint", "lbl.quiz": "Match my mood",
    "lbl.macro": "Macro: look closer", "lbl.openStrain": "Open strain", "lbl.hitOfWeek": "Strain of the week",
    "lbl.search": "Search", "lbl.searchHint": "Search: strain, flavor, effect, terpene",
    "lbl.category": "Section: {name}", "lbl.scrollPrev": "Scroll back", "lbl.scrollNext": "Scroll forward",
    "lbl.hits": "Hits", "lbl.add1g": "Add 1 g to the order", "lbl.addItem": "Add to order: {name}",
    "lbl.addToOrder": "Add to order for {p} ฿", "lbl.addOne": "Add to order", "lbl.soldOut": "Sold out",
    "lbl.typeAll": "All types", "lbl.typeIndica": "Indica", "lbl.typeSativa": "Sativa", "lbl.typeHybrid": "Hybrid",
    "lbl.effect": "{name}: {n} strains", "lbl.effectsMore": "More effects",
    "lbl.thcPrice": "Filter: THC and price", "lbl.thcPriceOn": "Filter: THC and price, {n} set",
    "lbl.sortRating": "Sort by rating", "lbl.sortThc": "Sort by THC",
    "lbl.sortPrice": "Sort by price", "lbl.sortName": "Sort A–Z",
    "lbl.thcMin": "THC, from", "lbl.thcMax": "THC, to", "lbl.priceMin": "Price per gram, from", "lbl.priceMax": "Price per gram, to",
    "lbl.resetFilters": "Reset filters", "lbl.found": "{n} of {t} found",
    "lbl.compare": "Add to compare", "lbl.comparing": "Comparing — remove",
    "lbl.fab": "Roll a joint",
    "lbl.tabPhoto": "Photo", "lbl.tab3d": "3D macro", "lbl.photoOpen": "Open photo full screen",
    "lbl.photoPrev": "Previous photo", "lbl.photoNext": "Next photo",
    "lbl.leafly": "Leafly — opens in a new tab", "lbl.weight": "Weight {g} g",
    "lbl.intoJoint": "Into a joint", "lbl.similar": "Similar strains", "lbl.lineage": "Lineage",
    "lbl.modePhoto": "Photo — real shot", "lbl.mode3d": "3D macro — infinite zoom",
    "lbl.zoom": "Macro zoom", "lbl.zoomIn": "Zoom in", "lbl.zoomOut": "Zoom out",
    "lbl.lampStudio": "Light: studio", "lbl.lampUv": "Light: UV Full Moon", "lbl.lampSun": "Light: sunlight",
    "lbl.searchClear": "Clear search", "lbl.searchClose": "Close search",
    "lbl.quick": "Quick search: {q}", "lbl.recent": "Search again: {q}", "lbl.recentClear": "Clear recent",
    "lbl.quizClose": "Close quiz", "lbl.quizBack": "Previous question", "lbl.quizNext": "Next question",
    "lbl.quizAnswer": "{q}: {a}", "lbl.quizRetake": "Retake", "lbl.toMenu": "Back to menu",
    "lbl.rollThis": "Roll this strain", "lbl.drinkPair": "Add the paired drink",
    "lbl.rank": "Rank {n}: {name}",
    "lbl.cmpSlot": "Compare, slot {n}", "lbl.cmpSlotEmpty": "Free compare slot",
    "lbl.cmpOpen": "Compare strains", "lbl.cmpClear": "Clear comparison", "lbl.cmpClose": "Close comparison",
    "lbl.cmpRemove": "Remove from comparison: {name}", "lbl.rollMix": "Roll a mix",
    "lbl.builderClose": "Close the builder", "lbl.builderReset": "Start over",
    "lbl.stepPrev": "Previous step", "lbl.stepNext": "Next step", "lbl.rollIt": "Roll it!",
    "lbl.step": "Step {n}: {name}",
    "lbl.stepStrains": "Strains", "lbl.stepMethod": "Method", "lbl.stepPaper": "Paper", "lbl.stepFilter": "Filter",
    "lbl.stepAddons": "Add-ins", "lbl.stepToppings": "Toppings", "lbl.stepRoll": "Roll",
    "lbl.preset": "Bartender's recipe: {name}", "lbl.myRecipe": "My recipe: {name}", "lbl.recipeDelete": "Delete recipe",
    "lbl.strainAdd": "Add strain: {name}", "lbl.strainRemove": "Remove strain: {name}",
    "lbl.grams": "{name} — grams", "lbl.gramsLess": "0.1 g less", "lbl.gramsMore": "0.1 g more",
    "lbl.method": "Method: {name}", "lbl.size": "Size: {name}", "lbl.tobacco": "Tobacco share",
    "lbl.paper": "Paper: {name}", "lbl.wrap": "Wrap: {name}", "lbl.filter": "Filter: {name}",
    "lbl.addon": "Add-in: {name}", "lbl.topping": "Topping: {name}", "lbl.level": "Strength: {name}",
    "lbl.skip": "Skip", "lbl.tapAsh": "Tap off the ash", "lbl.light": "Light it", "lbl.puff": "Puff",
    "lbl.rollAgain": "Roll again", "lbl.rollEdit": "Edit the recipe",
    "lbl.poster": "Poster card", "lbl.saveRecipe": "Save recipe", "lbl.savedRecipe": "In my recipes — remove",
    "lbl.copyRecipe": "Copy recipe", "lbl.download": "Download PNG", "lbl.posterClose": "Close the card",
    "lbl.cartClose": "Close the order", "lbl.qtyMinus": "Remove one", "lbl.qtyPlus": "Add one more",
    "lbl.lineRemove": "Remove from order: {name}", "lbl.tableField": "Table number or name",
    "lbl.placeOrder": "Place order", "lbl.sending": "Sending…", "lbl.ticketDone": "Done, close the ticket",
    "lbl.callBartender": "Call the bartender", "lbl.calling": "Calling the bartender…",
    "lbl.callCooldown": "The bartender is on the way. Again in {s} s",
    "lbl.tvPrev": "Previous slide", "lbl.tvNext": "Next slide", "lbl.tvPause": "Pause", "lbl.tvPlay": "Resume slides",
    "lbl.tvFullscreen": "Full screen", "lbl.tvFullscreenExit": "Exit full screen",
    "lbl.tvLang": "Screen language: {v}", "lbl.tvLangAuto": "auto", "lbl.tvExit": "Exit TV mode",
    "lbl.tvMusicPick": "Pick music on this device", "lbl.tvMusicPlay": "Play music",
    "lbl.tvMusicStop": "Stop music", "lbl.tvMusicClear": "Remove music from this device",
    "lbl.tvMusicStart": "Tap to start the music", "lbl.tvMusicVol": "Music volume",
    "lbl.staffClose": "Close the console", "lbl.digit": "Digit {n}", "lbl.backspace": "Delete digit",
    "lbl.lock": "Lock the console", "lbl.staffSearch": "Search by name",
    "lbl.fltAll": "All items", "lbl.fltCat": "Only: {name}", "lbl.fltSoldOut": "Sold out", "lbl.fltEdited": "Edited",
    "lbl.price": "{name} — price", "lbl.inStock": "In stock — mark sold out", "lbl.outStock": "Sold out — mark in stock",
    "lbl.hit": "Hit of the week", "lbl.hitOn": "Hit of the week — unset", "lbl.revert": "Revert",
    "lbl.export": "Export JSON", "lbl.import": "Import JSON", "lbl.resetAll": "Reset all changes",
    "lbl.changePin": "Change PIN", "lbl.tvMode": "TV mode", "lbl.qrMode": "Table QR codes",
    "lbl.downloadJson": "Download .json", "lbl.pickFile": "Pick a file", "lbl.replace": "Replace changes",
    "lbl.confirmReset": "Yes, reset", "lbl.savePin": "Save PIN", "lbl.dialogClose": "Close the window",
    "lbl.pinCur": "Current PIN", "lbl.pinNew": "New PIN", "lbl.pinRep": "Repeat new PIN",
    "lbl.tableNum": "Table number", "lbl.tableSave": "Save table", "lbl.notMyTable": "Not my table",
    "lbl.tablesFrom": "First table", "lbl.tablesTo": "Last table",
    "lbl.styleNight": "Style: night", "lbl.styleLight": "Style: light, saves ink",
    "lbl.print": "Print", "lbl.qrClose": "Close QR printing",
    "lbl.skipToMenu": "Skip to menu", "lbl.offline": "Offline", "lbl.install": "Add to home screen",
  },
});

// ——— labels ———
const normKey = (k) => { const s = String(k ?? ""); return s.startsWith("lbl.") ? s : "lbl." + s; };
export const hasLbl = (key) => key != null && key !== "" && (normKey(key) in L.ru || normKey(key) in L.en);
const fill = (s, vars) => (vars ? String(s).replace(/\{(\w+)\}/g, (m, v) => (vars[v] != null ? String(vars[v]) : m)) : String(s));
/** Translated accessible name for lbl key `key` ("close" or "lbl.close"), {var}s filled from `vars`. */
export function lbl(key, vars) { return fill(T(normKey(key)), vars); }

function parseVars(n) { try { return n.dataset.lblVars ? JSON.parse(n.dataset.lblVars) : undefined; } catch { return undefined; } }
function apply(n) {
  const key = n.getAttribute("aria-pressed") === "true" && n.dataset.lblOn ? n.dataset.lblOn : n.dataset.lbl;
  if (!key) return;
  const vars = parseVars(n), txt = lbl(key, vars);
  if (n.getAttribute("aria-label") !== txt) n.setAttribute("aria-label", txt);
  if (n.dataset.lblTitle === "off") return;
  const tk = n.dataset.lblTitle, title = tk ? (hasLbl(tk) ? lbl(tk, vars) : tk) : txt;
  if (n.getAttribute("title") !== title) n.setAttribute("title", title);
}
/** Re-translate aria-label + title of every [data-lbl] control under `root` (also root itself). */
export function relabel(root = document) {
  if (root.nodeType === 1 && root.dataset.lbl) apply(root);
  root.querySelectorAll?.("[data-lbl]").forEach(apply);
}
/** Give `node` a name: a lbl key (re-translated on language switch) or literal text. */
export function setLabel(node, keyOrText, vars) {
  if (!node) return;
  if (hasLbl(keyOrText)) {
    node.dataset.lbl = normKey(keyOrText);
    if (vars) node.dataset.lblVars = JSON.stringify(vars); else delete node.dataset.lblVars;
    apply(node);
  } else {
    delete node.dataset.lbl; delete node.dataset.lblOn; delete node.dataset.lblVars;
    const txt = fill(keyOrText ?? "", vars);
    node.setAttribute("aria-label", txt);
    if (node.dataset.lblTitle !== "off") node.setAttribute("title", txt);
  }
}
/** Toggle state: aria-pressed + swap to labelOn / label. */
export function setPressed(node, onState) {
  if (!node) return;
  node.setAttribute("aria-pressed", onState ? "true" : "false");
  apply(node);
}
const NUM_OK = /^[\d\s.,:/×x≈+\-−–%฿~#*·]*$/u;
function checkNum(num) { if (!NUM_OK.test(String(num))) console.warn("[ui] button number must be language-neutral:", num); }
const numHTML = (num, cur) => `<span class="b-num">${esc(num)}${cur ? `<span class="b-cur">${esc(cur)}</span>` : ""}</span>`;
/** Update (or add) the number after the icon; "" / null removes it. */
export function setNum(node, num, cur) {
  if (!node) return;
  let s = node.querySelector(":scope > .b-num");
  if (num == null || num === "") { s?.remove(); return; }
  checkNum(num);
  const tmp = document.createElement("span"); tmp.innerHTML = numHTML(num, cur);
  const fresh = tmp.firstChild, badge = node.querySelector(":scope > .b-badge");
  if (s) s.replaceWith(fresh); else if (badge) badge.before(fresh); else node.append(fresh);
}
/** Update (or add) the corner badge; 0 / "" hides it (buttons.css). */
export function setBadge(node, n) {
  if (!node) return;
  let s = node.querySelector(":scope > .b-badge");
  if (!s) { s = document.createElement("span"); s.className = "b-badge"; node.append(s); }
  const v = n == null ? "" : String(n);
  s.textContent = v === "0" ? "" : v;
  s.dataset.n = v || "0";
}

// ——— icons ———
const warned = new Set();
/** Sprite id with the "ic-" prefix, sanitised to [a-z0-9-]. */
export const icId = (id) => { const s = String(id ?? "").toLowerCase().replace(/[^a-z0-9-]/g, ""); return s.startsWith("ic-") ? s : "ic-" + s; };
/** true once the sprite is inlined and has this symbol. */
export const hasIcon = (id) => !!document.getElementById(icId(id));
/** Inline-SVG icon markup referencing the sprite. Decorative: the control carries the name. */
export function ic(id, cls = "") {
  const ref = icId(id);
  if (spriteIn && !warned.has(ref) && !document.getElementById(ref)) { warned.add(ref); console.warn("[ui] unknown icon:", ref); }
  return `<svg class="ic${cls ? " " + esc(cls) : ""}" aria-hidden="true" focusable="false"><use href="#${ref}"/></svg>`;
}
export function icEl(id, cls = "") {
  const t = document.createElement("template"); t.innerHTML = ic(id, cls);
  return t.content.firstChild;
}

// ——— icon-only chamfered button ———
const SHAPES = /(^|\s)(b-ic|b-ic-num|b-chip|b-tile|b-fab|b-switch|b-step|b-seg)(\s|$)/;
const ATTR_OK = /^[a-zA-Z_:][-a-zA-Z0-9_:.]*$/;
/** Icon-only <button> HTML (see the header comment for opts). */
export function ib(o = {}) {
  const extra = String(o.cls || "").trim();
  const hasNum = o.num != null && o.num !== "";
  let cls = "b";
  if (!SHAPES.test(extra)) cls += hasNum ? " b-ic-num" : " b-ic";
  if (o.icOn && !/(^|\s)b-toggle(\s|$)/.test(extra)) cls += " b-toggle";
  if (extra) cls += " " + extra;
  const a = [`type="${o.type === "submit" || o.type === "reset" ? o.type : "button"}"`, `class="${esc(cls)}"`];
  if (o.id) a.push(`id="${esc(o.id)}"`);
  // name: lbl key (re-translatable) or literal text
  const keyed = o.text == null && hasLbl(o.label);
  const offKey = keyed ? normKey(o.label) : "";
  const onKey = keyed && o.labelOn && hasLbl(o.labelOn) ? normKey(o.labelOn) : "";
  const useOn = onKey && o.pressed;
  const name = keyed ? lbl(useOn ? onKey : offKey, o.vars) : fill(o.text ?? o.label ?? "", o.vars);
  if (!name) console.warn("[ui] icon button without a name:", o.ic);
  a.push(`aria-label="${esc(name)}"`);
  if (o.title !== false) {
    const title = typeof o.title === "string" ? (hasLbl(o.title) ? lbl(o.title, o.vars) : o.title) : name;
    a.push(`title="${esc(title)}"`);
    if (typeof o.title === "string") a.push(`data-lbl-title="${esc(hasLbl(o.title) ? normKey(o.title) : o.title)}"`);
  } else a.push(`data-lbl-title="off"`);
  if (keyed) a.push(`data-lbl="${esc(offKey)}"`);
  if (onKey) a.push(`data-lbl-on="${esc(onKey)}"`);
  if (keyed && o.vars) a.push(`data-lbl-vars="${esc(JSON.stringify(o.vars))}"`);
  if (o.pressed != null) a.push(`aria-pressed="${o.pressed ? "true" : "false"}"`);
  if (o.disabled) a.push("disabled");
  if (o.busy) a.push(`aria-busy="true"`);
  for (const [k, v] of Object.entries(o.attrs || {})) {
    if (v == null || v === false || !ATTR_OK.test(k) || /^on/i.test(k)) continue;
    a.push(v === true ? k : `${k}="${esc(v)}"`);
  }
  let inner = o.icOn ? ic(o.ic, "ic-off") + ic(o.icOn, "ic-on") : o.ic ? ic(o.ic) : "";
  if (hasNum) { checkNum(o.num); inner += numHTML(o.num, o.cur); }
  if (o.count != null && o.count !== "") inner += `<span class="b-n">${esc(o.count)}</span>`;
  if (o.badge != null) { const v = String(o.badge); inner += `<span class="b-badge" data-n="${esc(v || "0")}">${v === "0" ? "" : esc(v)}</span>`; }
  return `<button ${a.join(" ")}>${inner}</button>`;
}
/** ib() as a live element. */
export function ibEl(o) { const t = document.createElement("template"); t.innerHTML = ib(o); return t.content.firstChild; }

// ——— sprite: fetch once, inline at the top of <body> ———
let spriteP = null, spriteIn = false;
export function loadSprite() {
  if (spriteP) return spriteP;
  spriteP = (async () => {
    if (document.getElementById("gtr-sprite")) return (spriteIn = true);
    try {
      const r = await fetch(SPRITE_URL, { credentials: "same-origin" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const doc = new DOMParser().parseFromString(await r.text(), "image/svg+xml");
      const svg = doc.documentElement;
      if (!svg || svg.localName !== "svg" || doc.getElementsByTagName("parsererror").length) throw new Error("bad sprite");
      // our own file, but keep the page clean anyway: no scripts, no handlers, no foreign content
      svg.querySelectorAll("script, foreignObject").forEach((n) => n.remove());
      for (const n of [svg, ...svg.querySelectorAll("*")]) for (const at of [...n.attributes]) if (/^on/i.test(at.name)) n.removeAttribute(at.name);
      const node = document.importNode(svg, true);
      node.id = "gtr-sprite";
      node.removeAttribute("style");
      node.setAttribute("aria-hidden", "true");
      node.setAttribute("focusable", "false");
      // not display:none — kept rendered at 0×0 so every engine resolves <use> into it
      node.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none";
      document.body.prepend(node);
      spriteIn = true;
      document.documentElement.classList.add("has-icons");
      return true;
    } catch (e) {
      console.warn("[ui] icon sprite not loaded, retrying when online:", e && e.message);
      spriteP = null;
      addEventListener("online", () => loadSprite(), { once: true });
      return false;
    }
  })();
  return spriteP;
}

// ——— long-press tip (touch / pen) ———
const TIP_SEL = ".b[aria-label], [data-tip]";
const MOVE_PX = 10, TIP_MS = 1600, SWALLOW_MS = 700, EDGE = 8, GAP = 10;
let tipEl = null, tipT = 0, press = null, swallow = null;
const tipText = (n) => n.getAttribute("aria-label") || (n.dataset.tip !== "off" && n.dataset.tip) || n.getAttribute("title") || "";
function tipNode() {
  if (!tipEl || !tipEl.isConnected) {
    tipEl = document.createElement("div");
    tipEl.className = "b-tip is-fixed";
    tipEl.setAttribute("aria-hidden", "true"); // the name is already the control's aria-label
    document.body.append(tipEl);
  }
  return tipEl;
}
/** Show the tip bubble for `node` (text defaults to its aria-label); auto-hides after `ms`. */
export function showTip(node, text = tipText(node), ms = TIP_MS) {
  if (!node || !text) return;
  const t = tipNode();
  t.classList.remove("on", "is-below");
  t.textContent = text;
  t.style.left = "0px"; t.style.top = "0px";
  const r = node.getBoundingClientRect(), w = t.offsetWidth, h = t.offsetHeight;
  const vw = document.documentElement.clientWidth || innerWidth, vh = innerHeight;
  const x = Math.max(EDGE, Math.min(vw - EDGE - w, r.left + r.width / 2 - w / 2));
  let y = r.top - GAP - h, below = false;
  if (y < EDGE) { y = r.bottom + GAP; below = true; }
  y = Math.max(EDGE, Math.min(vh - EDGE - h, y));
  t.style.left = Math.round(x) + "px"; t.style.top = Math.round(y) + "px";
  t.classList.toggle("is-below", below);
  void t.offsetWidth;
  t.classList.add("on");
  clearTimeout(tipT);
  tipT = setTimeout(hideTip, ms);
}
export function hideTip() { clearTimeout(tipT); tipEl?.classList.remove("on"); }
function endPress() { if (press) { clearTimeout(press.timer); press = null; } }
function onDown(e) {
  if (e.pointerType === "mouse" || !e.isPrimary) return;
  endPress();
  const n = e.target instanceof Element ? e.target.closest(TIP_SEL) : null;
  if (!n || n.dataset.tip === "off") return;
  press = { n, x: e.clientX, y: e.clientY, id: e.pointerId, shown: false };
  press.timer = setTimeout(() => {
    if (!press || press.n !== n || !n.isConnected) return;
    const text = tipText(n);
    if (!text) return;
    press.shown = true;
    showTip(n, text);
    try { navigator.vibrate?.(8); } catch {}
  }, LONG_PRESS_MS);
}
function onMove(e) { if (press && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVE_PX) endPress(); }
function onUp(e) {
  if (!press || e.pointerId !== press.id) return;
  if (press.shown) swallow = { n: press.n, until: performance.now() + SWALLOW_MS };
  endPress();
}
function onClick(e) {
  if (!swallow) return;
  const s = swallow; swallow = null;
  if (performance.now() > s.until || !(e.target instanceof Node) || !s.n.contains(e.target)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
}
function installLongPress() {
  if (window.__gtrTips) return;
  window.__gtrTips = true;
  addEventListener("pointerdown", onDown, { capture: true, passive: true });
  addEventListener("pointermove", onMove, { capture: true, passive: true });
  addEventListener("pointerup", onUp, true);
  addEventListener("pointercancel", (e) => { if (press && e.pointerId === press.id) { if (press.shown) swallow = { n: press.n, until: performance.now() + SWALLOW_MS }; endPress(); } }, true);
  addEventListener("click", onClick, true);
  // the OS long-press menu would cover the tip
  addEventListener("contextmenu", (e) => { if (press || (swallow && performance.now() < swallow.until)) e.preventDefault(); }, true);
  addEventListener("scroll", () => { endPress(); hideTip(); }, { capture: true, passive: true });
}

// ——— start-up ———
loadSprite();
installLongPress();
relabel();
on("lang", () => { relabel(); setTimeout(relabel, 0); hideTip(); });
