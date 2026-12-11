// Stone Shop: заказ со столика уходит бармену в Telegram.
//
// Меню Stone Shop (public/stone/) — статика без сборки. Гость собирает
// корзину, жмёт «Оформить», и клиент шлёт сюда короткий JSON. Здесь всё,
// что можно проверить без сети: разбор и обрезка входа, текст сообщения,
// конфиг Telegram и сам обработчик с зависимостями снаружи — ручка в
// src/routes/api.stone-order.ts только подставляет KV, IP и лимиты.
//
// Переменные окружения:
//   STONE_TG_BOT_TOKEN — бот магазина (фолбэк — TELEGRAM_BOT_TOKEN)
//   STONE_TG_CHAT_ID   — чат бара. Фолбэка на TELEGRAM_CHAT_ID нет и не
//                        будет: заказы магазина не имеют права попасть в
//                        служебные чаты GTR.
//   STONE_TG_THREAD_ID — необязательно: тема в группе-форуме
import type { KvNs } from "./kv-ns";
import { catalogPrice } from "./stone-prices";

export type StoneLang = "ru" | "en";
export type StoneItem = {
  name: string;
  qty: number;
  price: number;
  sub?: string;
  /** цена штуки по прайсу меню, если клиентская от неё отличается */
  list?: number;
  /** позицию не удалось сверить с прайсом (нет id/вида или такого нет в меню) */
  unlisted?: true;
};
export type StoneOrder = {
  type: "order" | "call";
  /** ключ идемпотентности от клиента: повтор из очереди не дублирует сообщение */
  id: string;
  no: string;
  table: string;
  items: StoneItem[];
  /** итог, пересчитанный сервером из позиций */
  total: number;
  /** итог, который показал клиент — только для сверки */
  clientTotal: number;
  lang: StoneLang;
  /** позиций сверх STONE_MAX.items — в сообщение не попали, бармену об этом пишем */
  dropped?: number;
  /** позиций, у которых количество урезано до STONE_MAX.qty */
  clamped?: number;
};

export type StoneReason =
  | "invalid"
  | "rate-limited"
  | "not-configured"
  | "telegram"
  | "network"
  | "origin"
  | "in-flight";

/** Чей лимит сработал (429): "table" — этот столик только что звал, бармен уже
 *  в курсе; "ip" — с этой сети слишком много запросов, сервис занят. */
export type StoneLimitScope = "table" | "ip";

export type StoneResult = {
  ok: boolean;
  delivered: boolean;
  reason?: StoneReason;
  /** только при reason "rate-limited" */
  scope?: StoneLimitScope;
  detail?: string;
  dup?: boolean;
  /** дошло не всё: позиции отрезаны лимитом — гостю показать номер на баре */
  partial?: boolean;
};

/** Пределы входа. Живой заказ в них помещается с запасом, мусор — нет. */
export const STONE_MAX = {
  /** байт UTF-8, не символов: кириллица весит вдвое больше, чем выглядит */
  body: 32_000,
  items: 40,
  name: 80,
  table: 40,
  no: 8,
  sub: 600,
  subLine: 120,
  subLines: 8,
  qty: 50,
  price: 1_000_000,
  /** у Telegram 4096 символов на сообщение — оставляем запас */
  message: 3900,
  /** в KV за день храним последние N заказов */
  keep: 200,
} as const;

/** Пороги по адресу. Гости бара сидят за одним Wi‑Fi и одним внешним IP,
 *  поэтому числа щедрые: защищаем чат бармена от флуда, а не гостя от себя. */
export const STONE_LIMITS = {
  order: { hits: 40, windowSec: 600 },
  call: { hits: 20, windowSec: 600 },
  /** один столик с одного адреса зовёт бармена не чаще, чем раз в минуту в среднем */
  callTable: { hits: 6, windowSec: 300 },
} as const;

// ——— разбор входа ———

// управляющие символы и bidi-переключатели: ими подделывают вид строки
// eslint-disable-next-line no-control-regex
const JUNK = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g;

/** Одна строка: без управляющих символов, пробелы схлопнуты, длина ограничена. */
export const cleanLine = (s: unknown, max: number): string =>
  String(s ?? "")
    .replace(JUNK, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();

/** Состав джойнта: строки через \n (или « · »), каждая обрезана. */
const cleanSub = (s: unknown): string => {
  const raw = String(s ?? "").slice(0, STONE_MAX.sub * 2);
  const parts = raw.includes("\n") ? raw.split("\n") : raw.split(" · ");
  return parts
    .map((p) => cleanLine(p, STONE_MAX.subLine))
    .filter(Boolean)
    .slice(0, STONE_MAX.subLines)
    .join("\n")
    .slice(0, STONE_MAX.sub);
};

const clampInt = (v: unknown, min: number, max: number, dflt: number): number => {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return dflt;
  return Math.min(max, Math.max(min, n));
};

export type ParseResult = { ok: true; order: StoneOrder } | { ok: false; error: string };

/** Проверить и обрезать заказ. Итог считаем сами: цифре клиента не верим. */
export function parseStoneOrder(raw: unknown): ParseResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "body" };
  const r = raw as Record<string, unknown>;
  const type = r.type === "call" ? "call" : r.type === "order" ? "order" : null;
  if (!type) return { ok: false, error: "type" };

  const no = String(r.no ?? "").replace(/[^0-9A-Za-z-]/g, "").slice(0, STONE_MAX.no);
  const id = String(r.id ?? "").replace(/[^0-9A-Za-z_-]/g, "").slice(0, 48);
  const table = cleanLine(r.table, STONE_MAX.table);
  const lang: StoneLang = r.lang === "en" ? "en" : "ru";

  const items: StoneItem[] = [];
  let dropped = 0, clamped = 0;
  if (type === "order") {
    const list = Array.isArray(r.items) ? r.items : [];
    for (const it of list) {
      if (!it || typeof it !== "object") continue;
      const o = it as Record<string, unknown>;
      const name = cleanLine(o.name, STONE_MAX.name);
      if (!name) continue;
      // лишние позиции не молча выкидываем: считаем, бармен увидит «ещё N поз.»
      if (items.length >= STONE_MAX.items) { dropped++; continue; }
      const rawQty = Math.round(Number(o.qty));
      if (Number.isFinite(rawQty) && rawQty > STONE_MAX.qty) clamped++;
      const item: StoneItem = {
        name,
        qty: clampInt(o.qty, 1, STONE_MAX.qty, 1),
        price: clampInt(o.price, 0, STONE_MAX.price, 0),
      };
      const sub = o.sub == null ? "" : cleanSub(o.sub);
      if (sub) item.sub = sub;
      // цена клиента — с его устройства; сверяем с прайсом меню
      const listed = catalogPrice(o);
      if (listed == null) item.unlisted = true;
      else if (listed !== item.price) item.list = listed;
      items.push(item);
    }
    if (!items.length) return { ok: false, error: "items" };
    if (!no) return { ok: false, error: "no" };
  }

  const total = items.reduce((a, it) => a + it.qty * it.price, 0);
  const clientTotal = clampInt(r.total, 0, STONE_MAX.price * STONE_MAX.items, total);
  return {
    ok: true,
    order: { type, id, no, table, items, total, clientTotal, lang, ...(dropped ? { dropped } : {}), ...(clamped ? { clamped } : {}) },
  };
}

/** Столик для счётчика вызовов: «VIP-3», «vip 3», «#Vip.3» и «ＶＩＰ３» — один столик.
 *  Регистр, пробелы, знаки препинания и ширина символов (NFKC) не различаются. */
export const tableKey = (table: string): string => {
  const t = table.normalize("NFKC").toLowerCase();
  return t.replace(/[\p{P}\p{Z}\s]+/gu, "") || t;
};

// ——— текст для бармена ———

export const escHtml = (s: string) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** 1630 → «1 630 ฿» (неразрывный пробел: сумма не переносится) */
export const thb = (n: number) =>
  String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " ฿";

/** Таиланд живёт в UTC+7 без летнего времени — Intl не нужен. */
const bkk = (now: number) => new Date(now + 7 * 3600_000).toISOString();
export const bkkDay = (now: number) => bkk(now).slice(0, 10);
export const bkkTime = (now: number) => bkk(now).slice(11, 16);

const itemBlock = (it: StoneItem, withSub: boolean): string => {
  const sum = it.qty * it.price;
  const price = it.qty > 1 ? `${thb(it.price)} × ${it.qty} = <b>${thb(sum)}</b>` : `<b>${thb(sum)}</b>`;
  const warn = it.list != null ? ` ⚠️ <i>в прайсе ${thb(it.list)}</i>` : it.unlisted ? " ⚠️ <i>нет в прайсе</i>" : "";
  const head = `▪️ <b>${it.qty}×</b> ${escHtml(it.name)} — ${price}${warn}`;
  if (!withSub || !it.sub) return head;
  const subs = it.sub.split("\n").map((l) => `      ↳ <i>${escHtml(l)}</i>`);
  return [head, ...subs].join("\n");
};

/** Сообщение в чат бара: русский для персонала, эмодзи для взгляда издалека. */
export function buildStoneMessage(o: StoneOrder, now = Date.now()): string {
  return composeStoneMessage(o, now).text;
}

/** То же + cut: часть позиций в текст не вошла (лимит позиций или длины). */
export function composeStoneMessage(o: StoneOrder, now = Date.now()): { text: string; cut: boolean } {
  const table = o.table ? `<b>${escHtml(o.table)}</b>` : "<i>не указан</i>";
  const when = `🕐 ${bkkTime(now)}` + (o.lang === "en" ? " · 🇬🇧 гость говорит по-английски" : "");

  if (o.type === "call") {
    return { text: [
      "🙋 <b>STONE SHOP · ЗОВУТ БАРМЕНА</b>",
      "",
      `🪑 Столик: ${table}`,
      when,
      "",
      "<i>Гость нажал «Позвать бармена» в меню.</i>",
    ].join("\n"), cut: false };
  }

  const head = [
    `🌿 <b>STONE SHOP · ЗАКАЗ #${escHtml(o.no)}</b>`,
    "",
    `🪑 Столик: ${table}`,
    when,
    "",
  ];
  const tail = ["━━━━━━━━━━━━━━", `💰 <b>ИТОГО: ${thb(o.total)}</b>`];
  if (Math.abs(o.clientTotal - o.total) >= 1)
    tail.push(`⚠️ <i>В меню гость видел ${thb(o.clientTotal)} — сверьте чек</i>`);
  const off = o.items.filter((it) => it.list != null || it.unlisted).length;
  if (off) tail.push(`⚠️ <i>Цена не по прайсу у ${off} поз. — проверьте перед оплатой</i>`);
  if (o.clamped) tail.push(`⚠️ <i>У ${o.clamped} поз. количество больше ${STONE_MAX.qty} — уточните у гостя</i>`);

  // длинный заказ: сначала прячем состав джойнтов, потом хвост позиций;
  // позиции сверх лимита (dropped) в «ещё N» входят всегда
  const extra = o.dropped ?? 0;
  const fit = (withSub: boolean, take: number) => {
    const lines = o.items.slice(0, take).map((it) => itemBlock(it, withSub));
    const rest = o.items.length - take + extra;
    if (rest > 0) lines.push(`<i>…и ещё ${rest} поз. — покажет гость</i>`);
    return [...head, ...lines, ...tail].join("\n");
  };
  let used = o.items.length;
  let msg = fit(true, used);
  if (msg.length > STONE_MAX.message) {
    msg = fit(false, used);
    while (msg.length > STONE_MAX.message && used > 1) msg = fit(false, --used);
  }
  return { text: msg, cut: extra > 0 || used < o.items.length };
}

// ——— Telegram ———

export type StoneTgConfig = { token: string; chatId: string; threadId?: number };
type Env = Record<string, string | undefined>;

/** Конфиг бота магазина или null. Чат GTR не принимается ни при каких условиях. */
export function stoneTgConfig(env: Env): StoneTgConfig | null {
  const token = (env.STONE_TG_BOT_TOKEN || env.TELEGRAM_BOT_TOKEN || "").trim();
  const chatId = (env.STONE_TG_CHAT_ID || "").trim();
  if (!token || !chatId) return null;
  // защита от опечатки в настройках: тот же id, что у служебного чата GTR
  if (env.TELEGRAM_CHAT_ID && chatId === env.TELEGRAM_CHAT_ID.trim()) return null;
  const thread = Number(env.STONE_TG_THREAD_ID);
  return { token, chatId, ...(Number.isInteger(thread) && thread > 0 ? { threadId: thread } : {}) };
}

export type SendResult =
  | { ok: true; /** чат стал супергруппой — новый id для STONE_TG_CHAT_ID */ migratedTo?: string }
  | { ok: false; reason: "telegram" | "network"; detail: string };

export async function sendStoneTelegram(
  cfg: StoneTgConfig,
  text: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SendResult> {
  const send = async (chatId: string) => {
    const res = await fetchImpl(`https://api.telegram.org/bot${cfg.token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
        ...(cfg.threadId ? { message_thread_id: cfg.threadId } : {}),
      }),
    });
    const body = (await res.json().catch(() => null)) as
      | { ok?: boolean; description?: string; parameters?: { migrate_to_chat_id?: number } }
      | null;
    return { res, body };
  };
  try {
    let { res, body } = await send(cfg.chatId);
    // Группа стала супергруппой (включили темы, сделали публичной): старый id
    // больше не принимает сообщения, Telegram называет новый. Заказ не теряем —
    // шлём туда; новый id отдаём наверх, чтобы его увидели в логах и вписали.
    const moved = !body?.ok ? body?.parameters?.migrate_to_chat_id : undefined;
    if (moved) {
      ({ res, body } = await send(String(moved)));
      if (res.ok && body?.ok) {
        console.warn(`stone-order: чат бара стал супергруппой, обновите STONE_TG_CHAT_ID на ${moved}`);
        return { ok: true, migratedTo: String(moved) };
      }
    }
    // description точнее кода: «chat not found», «bot was kicked»
    if (!res.ok || !body?.ok)
      return { ok: false, reason: "telegram", detail: (body?.description || `HTTP ${res.status}`).slice(0, 200) };
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: "network", detail: e instanceof Error ? e.message.slice(0, 200) : "сеть" };
  }
}

// ——— обработчик ———

type Limit = { hits: number; windowSec: number };
export type StoneDeps = {
  env: Env;
  kv: KvNs | null;
  ip: string;
  /** true — лимит исчерпан (в проде это tooMany из abuse.ts) */
  tooMany: (bucket: string, who: string, limit: Limit) => Promise<boolean>;
  fetch?: typeof fetch;
  now?: () => number;
};

export type StoneRecord = {
  id: string;
  no: string;
  table: string;
  items: StoneItem[];
  total: number;
  lang: StoneLang;
  at: string;
  delivered: boolean;
  reason?: StoneReason;
};

const json = (data: StoneResult, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

/** Журнал дня: последние 200 заказов. Повтор с тем же id обновляет запись. */
async function remember(kv: KvNs, o: StoneOrder, now: number, delivered: boolean, reason?: StoneReason) {
  const key = `stone:orders:${bkkDay(now)}`;
  let list: StoneRecord[] = [];
  try {
    const raw = await kv.get(key);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    if (Array.isArray(parsed)) list = parsed as StoneRecord[];
  } catch {
    list = [];
  }
  const rec: StoneRecord = {
    id: o.id,
    no: o.no,
    table: o.table,
    items: o.items,
    total: o.total,
    lang: o.lang,
    at: new Date(now).toISOString(),
    delivered,
    ...(reason ? { reason } : {}),
  };
  const i = o.id ? list.findIndex((r) => r.id === o.id) : -1;
  if (i >= 0) list[i] = { ...rec, at: list[i].at };
  else list.push(rec);
  await kv.put(key, JSON.stringify(list.slice(-STONE_MAX.keep)), { expirationTtl: 60 * 60 * 24 * 60 });
}

/** Заказ — только со своей страницы и только JSON. Иначе любой сайт слал бы «простые»
 *  POST (text/plain, без preflight) из браузеров своих посетителей — каждый со своим
 *  IP, мимо лимитов. Проверка здесь, а не в обёртках: обе проводки (gtrevent.com и
 *  stone-воркер) получают одно и то же. */
function guard(request: Request): Response | null {
  const h = request.headers;
  const own = new Set([new URL(request.url).host, h.get("x-forwarded-host"), h.get("host")].filter(Boolean));
  const origin = h.get("origin");
  let oh = "";
  if (origin) {
    try { oh = new URL(origin).host; } catch { oh = ""; }
  }
  if (h.get("sec-fetch-site") === "cross-site" || (origin && !own.has(oh)))
    return json({ ok: false, delivered: false, reason: "origin", detail: "origin" }, 403);
  if (!/^application\/json\b/i.test(h.get("content-type") ?? ""))
    return json({ ok: false, delivered: false, reason: "invalid", detail: "content-type" }, 415);
  // тело больше предела отбиваем по заголовку, не читая в память (байты, как и readBody)
  if (Number(h.get("content-length") ?? "0") > STONE_MAX.body)
    return json({ ok: false, delivered: false, reason: "invalid", detail: "body" }, 413);
  return null;
}

/** Тело не больше max байт. Считаем байты, а не raw.length: тот считал
 *  UTF-16-единицы, и тело из кириллицы проходило, весив до двух пределов.
 *  Читаем потоком: без Content-Length (chunked) лишнее не копится в памяти —
 *  бросаем на первом куске сверх предела. null — тело больше max; "" — пусто
 *  или поток упал. */
async function readBody(request: Request, max: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return "";
  }
  const buf = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    buf.set(c, at);
    at += c.byteLength;
  }
  // как request.text(): UTF-8, BOM в начале снимается, битые байты → U+FFFD
  return new TextDecoder().decode(buf);
}

/** KV — вспомогательное: его сбой (429 на частую запись ключа и т.п.) не должен ронять доставку. */
async function soft<T>(what: string, fn: () => Promise<T>, dflt: T): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    console.error(`stone-order: ${what}:`, e instanceof Error ? e.message : e);
    return dflt;
  }
}

export async function handleStoneOrder(request: Request, deps: StoneDeps): Promise<Response> {
  const now = (deps.now ?? Date.now)();
  const bad = guard(request);
  if (bad) return bad;
  const raw = await readBody(request, STONE_MAX.body);
  if (!raw) return json({ ok: false, delivered: false, reason: "invalid", detail: "body" }, raw === null ? 413 : 400);
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return json({ ok: false, delivered: false, reason: "invalid", detail: "json" }, 400);
  }
  const parsed = parseStoneOrder(data);
  if (!parsed.ok) return json({ ok: false, delivered: false, reason: "invalid", detail: parsed.error }, 400);
  const o = parsed.order;
  const kv = deps.kv;

  // сбой счётчика в KV — не повод не доставить заказ: считаем, что лимит не исчерпан.
  // scope в 429 нужен гостю: "table" — «бармен уже в курсе», "ip" — «сервис занят».
  const over = (bucket: string, who: string, limit: Limit) =>
    soft("limit", () => deps.tooMany(bucket, who, limit), false);
  const limited = (scope: StoneLimitScope) =>
    json({ ok: false, delivered: false, reason: "rate-limited", scope }, 429);
  // сначала адрес: исчерпанный адрес дальше не пишет в KV ни одного счётчика
  if (await over(`stone-${o.type}`, deps.ip, STONE_LIMITS[o.type])) return limited("ip");
  // столик — вместе с адресом: название столика пишет сам гость, и счётчик только
  // по нему давал бы кому угодно откуда угодно «съесть» вызовы чужого столика
  if (o.type === "call" && o.table &&
      (await over("stone-call-tbl", `${deps.ip}|${tableKey(o.table)}`, STONE_LIMITS.callTable)))
    return limited("table");

  // повтор из очереди клиента: сообщение уже у бармена — второй раз не шлём.
  // "pending" — тот же заказ прямо сейчас отправляет другой запрос (две вкладки):
  // ждём, клиент повторит и получит dup. KV согласован не мгновенно, поэтому
  // главная защита — замок очереди на клиенте (order.js), это — вторая линия.
  const sentKey = o.id ? `stone:sent:${o.type}:${o.id}` : "";
  const seen = kv && sentKey ? await soft("dup-check", () => kv.get(sentKey), null) : null;
  if (seen === "pending") return json({ ok: false, delivered: false, reason: "in-flight" }, 409);
  if (seen) return json({ ok: true, delivered: true, dup: true });

  const cfg = stoneTgConfig(deps.env);
  if (!cfg) {
    if (kv && o.type === "order") await soft("journal", () => remember(kv, o, now, false, "not-configured"), undefined);
    return json({ ok: true, delivered: false, reason: "not-configured" });
  }

  if (kv && sentKey) await soft("claim", () => kv.put(sentKey, "pending", { expirationTtl: 60 }), undefined);
  const msg = composeStoneMessage(o, now);
  const sent = await sendStoneTelegram(cfg, msg.text, deps.fetch ?? fetch);
  if (kv) {
    // сначала отметка «доставлено»: без неё повтор клиента отправит заказ второй раз
    if (sentKey) {
      if (sent.ok) await soft("sent-mark", () => kv.put(sentKey, "1", { expirationTtl: 60 * 60 * 24 }), undefined);
      else await soft("claim-release", () => kv.delete(sentKey), undefined);
    }
    if (o.type === "order") await soft("journal", () => remember(kv, o, now, sent.ok, sent.ok ? undefined : sent.reason), undefined);
  }
  if (!sent.ok) return json({ ok: false, delivered: false, reason: sent.reason, detail: sent.detail }, 502);
  const partial = msg.cut || !!o.clamped;
  return json({ ok: true, delivered: true, ...(partial ? { partial: true } : {}) });
}
