# Деплой GTR Event

## Текущий прод — Cloudflare Workers
**https://gtrevent.com** — собственный домен продукта. Зарегистрирован в
Cloudflare Registrar 27.08.2026, NS Cloudflare, привязан к воркеру как
Custom Domain через `routes` в `wrangler.jsonc`: DNS-запись и сертификат
Cloudflare заводит сам при деплое, руками в панели ничего не делается.

https://gtr-event-hub.gtr-event.workers.dev — технический адрес того же
воркера `gtr-event-hub`, аккаунт `2e3f6f6ab8e81085ca7022ebeb583868`.
Остаётся рабочим: на нём вебхук телеграма, и он выручает, если с доменом
что-то случится. Наружу — гостям, площадкам, артистам — всегда домен.

Адрес приложения живёт в одном месте: `src/gtr/app-url.ts`. Все письма,
кнопки бота и редиректы берут его оттуда — вписывать адрес руками нельзя.

Тариф Workers Free: 100 000 запросов в день, кредитов и карты не требует.

### Что при переезде на домен нужно сделать руками (вне репозитория)
1. **Spotify** — в кабинете разработчика добавить Redirect URI
   `https://gtrevent.com/api/spotify-callback`. Пока не добавлен, вход по
   Spotify отвечает INVALID_CLIENT; ручной выбор жанров работает всегда.
2. **Android (TWA)** — установленный APK собран под старый хост. Ссылки
   на новом домене откроются в браузере, пока приложение не пересобрано
   под `gtrevent.com` (`assetlinks.json` отдаётся тем же воркером, менять
   его не надо).
3. **Телеграм-бот** — вебхук стоит на том адресе, с которого его включали.
   Чтобы перевести бота на домен, откройте BOSS-дашборд **на gtrevent.com**
   и нажмите активацию телеграма: `tgActivateFn` берёт origin текущего
   запроса, поэтому вебхук переедет сам. Со старого адреса бот продолжит
   работать, пока вебхук не переставили.
4. **Почта команды** — логины остались вида `@gtr.events`. Это только
   имена аккаунтов, на работу продукта не влияет; смена логинов — отдельная
   миграция, иначе люди не войдут.

### Выкатка идёт сама из main

`wrangler` объявлен в devDependencies и ставится вместе с остальным
`npm ci`. Глобально его больше не ищем: 13.10.2026 первая успешно
дошедшая до деплоя выкатка упала с `exit code 127` — на машине он был,
а на раннере взяться было неоткуда.

`.github/workflows/deploy.yml`: мердж в `main` прогоняет тесты и
выкатывает воркер, потом сверяет отпечаток сборки в проде — молчаливо
«успешный» деплой, не доехавший до воркера, считается провалом.

Нужен один секрет в репозитории: **Settings → Secrets and variables →
Actions → `CLOUDFLARE_API_TOKEN`** (шаблон «Edit Cloudflare Workers»).
Без него выкатка останавливается на первом шаге с понятным текстом.

Почему это появилось: до автоматизации деплой был вот этой ручной
командой, и 30.08.2026 выяснилось, что в проде крутится сборка от 28-го,
а семь смердженных за день работ лежат в main и никуда не едут. Снаружи
это выглядело как «ничего не менялось».

Руками — если надо выкатить с машины, минуя GitHub:

```bash
CLOUDFLARE_API_TOKEN=<токен> CLOUDFLARE_ACCOUNT_ID=2e3f6f6ab8e81085ca7022ebeb583868 \
  npm run deploy:cf
```

`deploy:cf` = сборка (пресет cloudflare_module) + patch-wrangler.mjs
(доклеивает биндинг KV в сгенерированный wrangler.json) + wrangler deploy.

Общая база: Workers KV `gtr-event-store`
(id a26fc466919d43e4a2e684d8765810b8, биндинг GTR_KV) — пользователи
(user:<email>), события (draft:<id>), заявки (req:<id>). Выбирали D1,
но токен «Edit Cloudflare Workers» не имеет прав на D1 — KV входит в
шаблон. Для переезда на D1: добавить в токен право D1:Edit.

Токен — аккаунт-токен (`cfat_…`), создан по шаблону «Edit Cloudflare Workers».
В репозитории его не храним; проверка живости:
`curl https://api.cloudflare.com/client/v4/accounts/<acc>/tokens/verify -H "Authorization: Bearer <токен>"`.

Секреты воркера уже заданы (`wrangler secret put <NAME> --name gtr-event-hub`):
GTR_ACCESS_PASSWORD (пароль стенда), GTR_SESSION_SECRET (подпись сессий).
process.env в воркере наполняется автоматически: nodejs_compat +
compatibility_date ≥ 2025-04-01.

Имя воркера передаём флагом `--name`: сгенерированный
.output/server/wrangler.json называет его `pelikilya-hub-gtreventhub`.

## Запасной прод — Netlify
https://gtr-event-hub.netlify.app (id eefd39cc-1467-4599-903b-7137410f841b).
Заблокирован «credit usage exceeded» до сброса месячного цикла тарифа.
После сброса: `npm run build` (пресет netlify) + деплой готовой папки:

```bash
NETLIFY_AUTH_TOKEN=<PAT> npx netlify deploy --prod \
  --site eefd39cc-1467-4599-903b-7137410f841b --dir dist
```

## Из песочницы Claude Code
Node fetch не видит HTTPS_PROXY — перед деплой-командами ставить
`NODE_USE_ENV_PROXY=1` (подробнее в README). Свежесозданный поддомен
workers.dev поднимает TLS-сертификат несколько минут — «handshake failure»
сразу после первого деплоя это норма, просто подождать.

## Telegram: где живут фирменные эмодзи, а где нет

Наш пак кастомных эмодзи (`BRAND_EMOJI` в `src/gtr/tg.ts`) работает не везде —
это ограничение Telegram, а не наш код. Проверено вживую 27.08.2026 на
@Gtrcom1_bot:

| Куда | Результат |
|---|---|
| Личка боту (`sendMessage`, HTML) | работает — в ответе три `custom_emoji` |
| Вопрос опроса (`question_parse_mode: "HTML"`) | работает — `question_entities: custom_emoji` |
| Пост в канал @gtr_live | **вырезаются** — сущностей в посте нет вовсе |
| Реакция кастомным эмодзи (`setMessageReaction`) | **REACTION_INVALID** |

Кастомные эмодзи в постах канала Telegram открывает только после бустов —
пока бустов нет, канал показывает обычный знак-подложку. Поэтому вопросы
опросов начинаются именно с того знака, который есть в карте `BRAND_EMOJI`:
`brandEmojify` подменяет его по точному совпадению, а без пака остаётся
читаемый обычный эмодзи. Сторож — блок «фирменный слой» в
`src/gtr/__tests__/community-marketing.test.ts`.

Реакции кастомным эмодзи не пытаться чинить: Bot API принимает в
`setMessageReaction` только эмодзи из фиксированного списка Telegram.

## Stone Shop: заказы бармену в Telegram

Меню магазина — статика `public/stone/` (адрес `/stone/`). «Оформить заказ»
и «🙋 Позвать бармена» шлют POST на `/api/stone-order`, сервер пишет в чат
бара. Ручка — `src/routes/api.stone-order.ts`, логика —
`src/gtr/stone-order.ts`, тесты — `src/gtr/__tests__/stone-order.test.ts`,
клиент — `public/stone/order.js`.

| Переменная | Что это |
|---|---|
| `STONE_TG_BOT_TOKEN` | Токен бота магазина от @BotFather. Не задан — берётся `TELEGRAM_BOT_TOKEN` (бот GTR), но лучше отдельный бот: у бота GTR стоит вебхук, и в группе бара он начнёт получать чужие апдейты. |
| `STONE_TG_CHAT_ID` | Id чата бара. **Фолбэка на `TELEGRAM_CHAT_ID` нет и не будет** — заказы магазина не имеют права попасть в служебные чаты GTR. Если вписать сюда тот же id, что в `TELEGRAM_CHAT_ID`, сервер сочтёт настройку ошибкой и ничего не отправит. |
| `STONE_TG_THREAD_ID` | Необязательно: id темы, если группа бара — форум с темами. |

Задаются как остальные секреты: в Cloudflare —
`wrangler secret put STONE_TG_CHAT_ID --name gtr-event-hub`, в Netlify —
Site settings → Environment variables. После — передеплой.

Как узнать chat id группы бара:
1. @BotFather → `/newbot` → получить токен.
2. Создать группу для барменов и добавить туда бота.
3. Написать в группе любое сообщение, например `/start`.
4. Открыть в браузере `https://api.telegram.org/bot<ТОКЕН>/getUpdates` и
   взять `message.chat.id` — у групп он отрицательный (`-100…`).
   `getUpdates` работает только у бота без вебхука; если ответ «Conflict:
   can't use getUpdates method while webhook is active» — это бот с
   вебхуком (например, GTR). Тогда временно добавить в группу @RawDataBot:
   он пришлёт JSON с `chat.id`, после чего его удалить.
5. Включение тем или переход группы в супергруппу меняет id — Telegram
   ответит «group chat was upgraded to a supergroup chat» с новым
   `migrate_to_chat_id`. Его и вписать в `STONE_TG_CHAT_ID`.

Проверка в проде (периметр режет `curl` по User-Agent, поэтому `-A`):

```bash
curl -A 'Mozilla/5.0' -X POST https://gtrevent.com/api/stone-order \
  -H 'content-type: application/json' -d '{"type":"call","table":"тест"}'
```

- `{"ok":true,"delivered":true}` — в чате бара «🙋 ЗОВУТ БАРМЕНА».
- `{"ok":true,"delivered":false,"reason":"not-configured"}` — переменные
  не видны серверу (или чат совпал с чатом GTR). Гость в этом случае видит
  на чеке «Покажите номер на баре» — заказ принимается по номеру.
- `{"ok":false,"reason":"telegram","detail":"…"}` (HTTP 502) — Telegram
  отказал: бот не в группе, неверный id, бота удалили.
- `{"ok":false,"delivered":false,"reason":"rate-limited","scope":"…"}`
  (HTTP 429) — сработал лимит. `scope:"table"` — этот столик с этого адреса
  только что звал, клиент пишет гостю «бармен уже в курсе»; `scope:"ip"` —
  с этого адреса слишком много запросов, клиент пишет «сервис занят».
- HTTP 413 `detail:"body"` — тело больше 32 000 байт UTF-8 (не символов:
  кириллица весит вдвое больше).

Что ещё нужно знать:
- **Журнал.** KV `stone:orders:<YYYY-MM-DD>` — последние 200 заказов дня
  (дата по Бангкоку), хранится 60 дней. Вызовы бармена в журнал не пишутся.
- **Без дублей.** У заказа есть id от клиента; доставленный id помнится
  сутки (`stone:sent:…`), повтор из очереди второй раз в чат не пишет.
- **Лимиты по IP** щедрые — гости бара сидят за одним Wi‑Fi: 40 заказов и
  20 вызовов за 10 минут. Сверх того один столик с одного адреса зовёт
  бармена не чаще 6 раз за 5 минут: счётчик — адрес + столик в нормальной
  форме («VIP-3», «vip 3» и «Vip3» — один столик). Только по названию его
  считать нельзя: название пишет сам гость, и кто угодно откуда угодно выбрал
  бы вызовы чужого столика. Ответ 429 несёт `scope` (см. выше).
- **Без сети.** Клиент кладёт неотправленный заказ в `localStorage`
  (`stone.outbox`) и досылает сам: по событию `online`, при возврате во
  вкладку и по таймеру (3 с → 5 мин). Заказ старше трёх часов выбрасывается.
- **Итог считает сервер** из позиций. Если сумма в меню у гостя другая,
  в сообщении появится строка «сверьте чек».

## Stone Shop на stone.bangtaostyle.com — отдельный воркер

**https://stone.bangtaostyle.com** — меню магазина отдельно от GTR. Это
воркер `stone-shop` в **другом** аккаунте Cloudflare — Bangtao
(`067ec9d09cce203c99767bf9a252fa62`), где живёт зона `bangtaostyle.com`.
К воркеру `gtr-event-hub` и домену gtrevent.com он отношения не имеет.
Соседний `phangan.bangtaostyle.com` — чужой воркер `stone-phangan`, не трогать.

- Код: `infra/stone-shop/worker.ts`, конфиг: `infra/stone-shop/wrangler.jsonc`,
  проверка типов: `infra/stone-shop/tsconfig.json` (корневой tsconfig смотрит
  только в `src`).
- Статика — та же `public/stone/`. `scripts/build-stone-site.mjs` кладёт её в
  `.output/stone-site/stone/`, поэтому пути `/stone/…` работают без правок,
  а корень `/` отдаёт `/stone/index.html`. Файлы, на которые меню ссылается
  от корня (шрифты `/fonts/g/…`), сборка находит сама и берёт из `public/`;
  ссылка в никуда роняет сборку — первая выкатка 10.12.2026 уехала без
  шрифтов именно так.
- По умолчанию сборка берёт **коммит HEAD**, а не рабочую копию: выкатывается
  закоммиченное. `node scripts/build-stone-site.mjs <ref>` — другой коммит,
  `--worktree` — рабочая копия для локальной проверки.
- Через воркер идут только HTML-входы (`/`, `/stone/`) и `/api/*`
  (`run_worker_first`): там переадресация http→https (308) и корень сайта.
  Картинки, скрипты и шрифты Cloudflare отдаёт сам, с заголовками из
  `_headers`, который пишет сборка: HSTS (без `includeSubDomains` — зона
  общая), `noindex`, запрет встраивания чужими сайтами, кэш фото на сутки.
- `/api/stone-order` — та же `handleStoneOrder` из `src/gtr/stone-order.ts`.
  Она же отбивает чужой `Origin` (403), не-JSON (415) и тело больше
  32 000 байт (413): по `Content-Length`, а без него — при чтении потоком,
  не дочитывая лишнего. KV `stone-shop`
  (`6760cd795a934499a7ef0d80a2346b7b`, биндинг `STONE_KV`): лимиты, журнал
  дня, защита от дублей.
- `workers_dev: false` — адреса `*.workers.dev` у воркера нет, только домен.

Выкатка. Токен — именно Bangtao. `account_id` вписан в конфиг и у wrangler
главнее переменной `CLOUDFLARE_ACCOUNT_ID`, так что чужой аккаунт из
окружения деплой не уведёт:

```bash
CLOUDFLARE_API_TOKEN=$CF_BANGTAO_TOKEN NODE_USE_ENV_PROXY=1 npm run deploy:stone
```

`deploy:stone` = проверка типов воркера + сборка статики из HEAD +
`wrangler deploy`.

Telegram бара для этого воркера задаётся его собственными секретами —
секреты gtr-event-hub сюда не попадают:

```bash
npx wrangler secret put STONE_TG_BOT_TOKEN --config infra/stone-shop/wrangler.jsonc
npx wrangler secret put STONE_TG_CHAT_ID   --config infra/stone-shop/wrangler.jsonc
```

или в панели: Workers & Pages → stone-shop → Settings → Variables and
Secrets. Пока они не заданы, заказ проходит, но гость видит «Покажите номер
на баре», а в журнал KV пишется `not-configured`. Секреты переживают
`wrangler deploy`, повторно задавать их после выкатки не нужно.

Найти chat id без токена в руках помогает служебная ручка
`/api/stone-tg/setup`. Она есть, только пока у воркера задан секрет
`STONE_SETUP_KEY` (ключ идёт в заголовке `x-setup-key`), иначе 404:

- `GET` — бот (`getMe`), вебхук и чаты из `getUpdates` с id, названием,
  статусом бота и `migratedTo`. Бот попадает в список, как только его
  добавили в группу (`my_chat_member`), писать в группу не обязательно.
- `POST` — проверочное сообщение в настроенный чат тем же путём, что заказы.

После настройки ключ удаляют, и ручка пропадает:
`npx wrangler secret delete STONE_SETUP_KEY --config infra/stone-shop/wrangler.jsonc`.

Если группу потом сделают супергруппой (включат темы), Telegram сменит её
id. Заказ всё равно дойдёт: `sendStoneTelegram` повторит отправку на новый
id. В лог воркера при этом пишется «обновите STONE_TG_CHAT_ID на …», и
новый id стоит вписать, чтобы не тратить лишний запрос на каждый заказ.
