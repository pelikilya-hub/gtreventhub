# ТЗ: реалистичное видео скрутки джойнта для Stone Shop by GTR

Генерация: Grok Imagine (text-to-video и image-to-video).
Куда пойдёт: экран «Скрути свой» в меню stone.bangtaostyle.com. После конструктора гость смотрит, как крутят его джойнт. Сейчас там рисованная анимация, её заменят видеоклипы.

---

## 1. Как это будет работать в приложении

- Скрутка разбита на этапы. Каждый этап — отдельный короткий клип, и приложение склеивает их по очереди:
  гриндер → засыпка → добавки → скрутка → твист → (топпинги) → готово → поджиг → дым.
- Набор клипов приложение выбирает по способу: конус, прямой/сплиф, блант, бонг.
- Поверх видео приложение показывает свой интерфейс:
  - **верх кадра** (≈15 %): заголовок этапа, например «ГРИНДЕР»;
  - **углы**: кнопки «звук», «закрыть», «пропустить»;
  - **низ кадра** (≈20 %): водяной знак STONE SHOP, после скрутки — название, цена и кнопки.
  
  Поэтому верх и низ кадра должны быть спокойными и тёмными. Действие происходит в центре.
- Каждый этап на экране идёт 2–3 секунды. Клип можно генерировать на 5–6 секунд, лишнее я обрежу или ускорю. Главное, чтобы действие начиналось в первую же секунду.

## 2. Технические требования

| Параметр | Требование |
|---|---|
| Формат кадра | Два мастера: **9:16** (телефоны) и **16:9** (десктоп и ТВ в баре). Если выходит только один, то **1:1**, а всё важное в центральных 60 %. |
| Разрешение | Максимальное доступное: лучше 1080p, минимум 720p. |
| Длительность | 4–6 с на клип, только петли (п. 4) по 4–6 с. |
| Камера | **Неподвижная, на штативе.** Без наездов, панорам, тряски и монтажных склеек внутри клипа. Ракурс во всех клипах один: сверху под 60–70° (3/4 сверху). |
| Композиция | Действие в центральных 60 % кадра. Верх ≈15 % и низ ≈20 % — тёмный фон без важных деталей. По краям ничего важного: кадр будут подрезать. |
| Звук | Не нужен: в приложении свои звуки. Если Grok добавит, не страшно, я уберу. |
| Текст и логотипы | **Нигде в кадре**: ни на гриндере, ни на бумаге, ни на зажигалке. Нейросеть рисует буквы криво, а свой логотип мы добавим сами. |
| Водяной знак | Без водяного знака Grok, если это позволяет тариф. |
| Непрерывность | Каждый следующий клип делается **из последнего кадра предыдущего** (image-to-video). Так руки, стол, свет и бумага совпадают и склейка не видна. |

## 3. Единый стиль (одинаковый во всех клипах)

- **Сцена:** барная стойка из тёмного ореха, матово-чёрный фон. Далеко сзади, не в фокусе, тонкая красная неоновая линия (цвет GTR #e5231b). Больше ничего.
- **Свет:** мягкий тёплый ключевой свет сверху слева, глубокие тени, кинематографичный низкий ключ.
- **Оптика:** фотореализм, макро, 35–50 мм, малая глубина резкости.
- **Руки:** одна пара взрослых рук. Слегка загорелая кожа, короткие чистые ногти без лака, без колец, часов и тату. Видны манжеты чёрной рубашки с закатанными рукавами. Лиц и людей на фоне нет.
- **Реквизит** (без надписей и логотипов):
  - матово-чёрный металлический гриндер;
  - маленькая стеклянная банка с шишками;
  - пачка бумаги без печати;
  - белый картонный фильтр-«W»;
  - матово-чёрная зажигалка;
  - чёрная керамическая пепельница;
  - чёрная ручка-трамбовка.
- **Шишки:** настоящий молотый каннабис, зелёный с рыжими волосками и блеском трихом. Не порошок, не чай, не кислотно-зелёный.

**Блок стиля — добавлять в начало каждого промпта (EN):**

```
Photorealistic cinematic macro video. Locked-off static camera on a tripod, top-down 3/4 angle (about 65 degrees), no camera movement, no zoom, no cuts. Dark walnut bar counter, matte black background, a thin red neon line far behind, out of focus. Warm soft key light from top left, deep shadows, low-key moody bar lighting, shallow depth of field, 50mm. One pair of adult hands, lightly tanned skin, short clean nails, no rings, no watch, no tattoos, black shirt sleeves rolled up. Action stays in the center of the frame; the top and bottom of the frame stay dark and empty. Realistic hand anatomy, natural physics. No text, no letters, no logos, no brand names anywhere.
```

**Чего избегать (если у Grok есть negative prompt, вставлять туда; если нет, дописать в конец промпта):**

```
Avoid: text, letters, logos, watermarks, extra or fused fingers, deformed hands, paper passing through fingers, objects morphing or changing size, flower appearing from nowhere, camera shake, zoom, cuts, faces, people in the background, plastic CGI look, oversaturated neon-green weed, powdery or tea-like flower.
```

## 4. Список клипов

**Приоритеты:** P1 — основной набор «Конус», без него не начинаем. P2 — остальные способы. P3 — варианты бумаги, фильтров и топпингов.

### Мастер-кадр (сделать первым)

Отдельная **картинка** для каждого формата (9:16 и 16:9): стойка, руки, реквизит, свет. Это эталон, от которого идут все клипы. Сначала утверждаем его, потом генерируем видео.

```
[STYLE BLOCK] Still frame: on the counter lie a matte black metal grinder, a small glass jar with dense cannabis buds, an unprinted booklet of light-brown hemp rolling papers, a plain white cardboard filter tip, a matte black lighter and a black ceramic ashtray. Two hands rest calmly near the grinder.
```

### A. Конус, конопляная бумага, картонный фильтр — P1

| № | Этап в приложении | Что происходит | Длит. |
|---|---|---|---|
| A1 | Гриндер | Руки крутят гриндер, открывают крышку, внутри молотые шишки | 5 с |
| A2 | Засыпка (начало) | Руки сворачивают картонный фильтр «W» в цилиндр и кладут его на край раскрытой бумаги | 4–5 с |
| A3 | Засыпка | Молотые шишки ровно рассыпаются по сгибу бумаги, у кончика гуще (форма конуса) | 5 с |
| A4 | Добавки | Сверху посыпают золотистый киф тонкой полосой | 3–4 с |
| A5 | Скрутка | Подворачивают край, скручивают конус, заклеивают клеевую полоску кончиком пальца | 5–6 с |
| A6 | Твист | Трамбуют ручкой с открытого конца и закручивают кончик | 4–5 с |
| A7 | Готово | Готовый конус лежит на стойке, по бумаге скользит блик. **Бесшовная петля** | 4 с |
| A8 | Поджиг | Пламя зажигалки поджигает кончик, загорается уголёк, первый дымок | 4 с |
| A9 | Дым | Джойнт лежит на краю пепельницы, уголёк тлеет, вьётся дым. **Бесшовная петля** | 4–6 с |

**Промпты (EN)** — к каждому спереди [STYLE BLOCK], сзади Avoid:

- **A1:** `The hands twist the matte black grinder several times, then lift the lid to reveal fluffy, freshly ground cannabis flower, green with orange hairs and sparkling trichomes.`
- **A2:** `The hands fold a plain white cardboard strip into a small W-shaped crutch, roll it into a tight cylinder and place it at the left end of an open, unprinted light-brown hemp rolling paper lying on the counter.`
- **A3:** `The fingers sprinkle freshly ground cannabis flower evenly along the crease of the open hemp paper, more at the far end to form a cone shape, then gently level it with a fingertip.`
- **A4:** `The fingers sprinkle a thin line of golden kief over the ground flower inside the open paper.`
- **A5:** `The hands tuck the paper edge over the flower and roll it into a neat cone joint with the cardboard filter at the narrow end, then seal the gum line with a fingertip. The paper stays one continuous sheet.`
- **A6:** `The hands gently pack the open wide end of the cone joint with a black pen, then twist the paper tip closed.`
- **A7 (loop):** `A finished hemp-paper cone joint lies still on the dark walnut counter, a slow soft highlight glides along the paper. Nothing else moves. Seamless loop: the last frame matches the first frame.`
- **A8:** `One hand holds the cone joint, the other flicks a matte black lighter; the flame lights the twisted tip, the paper burns away and a glowing orange ember appears with the first thin wisp of smoke.`
- **A9 (loop):** `The lit cone joint rests on the edge of a black ceramic ashtray, the ember glows softly and a thin ribbon of smoke curls upward and drifts away. No hands. Seamless loop: the last frame matches the first frame.`

### B. Прямой и сплиф — P2

Гриндер, поджиг и дым берём из набора A. Новые клипы:

- **B3 (сплиф, засыпка):** `The fingers sprinkle ground cannabis flower mixed with fine brown rolling tobacco evenly along an open, unprinted light-brown paper, an even line of the same thickness end to end.`
- **B3s (прямой, засыпка):** то же самое без табака: `...ground cannabis flower, an even line of the same thickness end to end.`
- **B5 (скрутка):** `The hands roll the paper into a straight, even cylinder joint of the same width end to end, with the cardboard filter at one end, and seal the gum line with a fingertip.`
- **B7 (готово, петля):** как A7, но `a straight cylinder joint`.

### C. Блант — P2

- **C3 (засыпка):** `The hands open a brown tobacco-leaf blunt wrap on the counter and fill it evenly with ground cannabis flower.`
- **C5 (скрутка):** `The hands roll the leaf wrap into a thick, even blunt, seal the seam with a fingertip, then pass a lighter flame along the seam a few centimetres away to dry it.`
- **C7 (готово, петля):** `A finished thick brown leaf-wrapped blunt lies still on the counter, a slow highlight glides along it. Seamless loop.`
- **C8 (поджиг)** и **C9 (дым, петля):** как A8/A9, но `the blunt`.

### D. Бонг — P2

Лиц и затяжки в кадре нет: только чаша и колба.

- **D3 (набиваем чашу):** `The fingers pack ground cannabis flower into the glass bowl piece of a clear glass bong standing on the counter, firm but not tight.`
- **D4 (добавки сверху):** `The fingers sprinkle golden kief on top of the packed bowl.`
- **D8 (поджиг):** `A lighter flame is held over the packed bowl, the flower glows orange and the water in the clear glass chamber bubbles; milky smoke starts to fill the chamber. Only hands and the bong are visible.`
- **D9 (дым, петля):** `Milky white smoke slowly swirls inside the clear glass chamber of the bong, the bowl ember glows softly. No hands. Seamless loop.`

### E. Варианты бумаги — P3

Перегенерировать только **A5 (скрутка)** и **A7 (готово)**, заменив в промпте `hemp paper`:

| В приложении | Вставить в промпт |
|---|---|
| Рисовая | `ultra-thin white rice paper, slightly translucent` |
| Неотбеленная | `unbleached brown paper` |
| Стеклянная (целлюлоза) | `clear transparent cellulose paper, the green flower visible through it` |
| Золотая | `shiny 24k gold foil rolling paper` |
| Манго | `pale orange flavoured paper` |
| Виноград | `pale purple flavoured paper` |

### F. Фильтры и топпинги — P3

Перегенерировать **A7 (готово)** с изменённой деталью:

- Стеклянный типс: `with a clear glass filter tip`
- Деревянный типс: `with a light wooden filter tip`
- Кольцо кифа (twax): `with a thick ring of golden kief stuck around the middle of the joint`
- Рельсы розина: `with thin amber rosin lines running along the joint`
- Хлопья золота: `with tiny edible gold leaf flakes stuck on the paper`

## 5. Порядок генерации

1. Мастер-кадр 9:16. Утвердить.
2. A1 из мастер-кадра: image-to-video, [STYLE BLOCK] + промпт A1 + Avoid.
3. Каждый следующий клип: на вход **последний кадр утверждённого предыдущего** клипа плюс его промпт. A7 и A9 тоже от последнего кадра предыдущего клипа.
4. На каждый клип 3–4 дубля, выбрать лучший по чек-листу (п. 6).
5. Повторить всё для 16:9, от своего мастер-кадра.
6. Потом P2, потом P3.

## 6. Чек-лист приёмки клипа

- [ ] На каждой руке 5 пальцев, пальцы не сливаются и не проходят сквозь бумагу.
- [ ] Бумага, джойнт и гриндер не меняют форму и размер скачком. Шишки не появляются из ниоткуда.
- [ ] Нигде нет букв, надписей и логотипов.
- [ ] Камера неподвижна. Свет и стол такие же, как в предыдущем клипе.
- [ ] Первый кадр совпадает с последним кадром предыдущего клипа.
- [ ] Шишки похожи на настоящие (зелёные, рыжие волоски, трихомы), а не на порошок или чай.
- [ ] Дым и огонь естественные, не «компьютерные».
- [ ] Верх и низ кадра тёмные и спокойные.
- [ ] Петли (A7, A9, C7, D9): конец переходит в начало без скачка.

## 7. Сдача файлов

- **Имена:** `roll-<набор>-<номер>-<этап>-<формат>.mp4`, например `roll-cone-A3-fill-9x16.mp4`, `roll-blunt-C5-roll-16x9.mp4`.
- **Формат:** оригинальные MP4 из Grok без пересжатия, плюс мастер-кадры в PNG.
- Одна папка или архив со списком: что готово, что нет.

## 8. Что я сделаю после получения

- **Монтаж:** подрежу клипы до 2–3 с на этап, совмещу стыки, сделаю короткие наплывы между этапами.
- **Цвет:** цветокор под GTR — глубокий чёрный и красный неоновый контур.
- **Сжатие:** WebM (AV1/VP9) плюс MP4 H.264 для старых iPhone, ≈0,6–1,5 МБ на клип, постеры-кадры.
- **В приложении:**
  - клип выбирается по способу и бумаге;
  - заголовки, кнопки и цена остаются поверх видео;
  - следующий клип грузится, пока играет текущий, основной набор кешируется для оффлайна;
  - рисованная анимация остаётся запасной: для медленного интернета, режима «меньше движения» и вариантов без клипа.
