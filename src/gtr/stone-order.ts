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

export type StoneLang = "ru" | "en";
export type StoneItem = { name: string; qty: number; price: number; sub?: string };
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
};

export type StoneReason =
  | "invalid"
  | "rate-limited"
  | "not-configured"
  | "telegram"
  | "network";

export type StoneResult = {
  ok: boolean;
  delivered: boolean;
  reason?: StoneReason;
  detail?: string;
  dup?: boolean;
};

/** Пределы входа. Живой заказ в них помещается с запасом, мусор — нет. */
export const STONE_MAX = {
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
  /** один столик не может звать бармена чаще, чем раз в минуту в среднем */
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
  if (type === "order") {
    const list = Array.isArray(r.items) ? r.items : [];
    for (const it of list.slice(0, STONE_MAX.items)) {
      if (!it || typeof it !== "object") continue;
      const o = it as Record<string, unknown>;
      const name = cleanLine(o.name, STONE_MAX.name);
      if (!name) continue;
      const item: StoneItem = {
        name,
        qty: clampInt(o.qty, 1, STONE_MAX.qty, 1),
        price: clampInt(o.price, 0, STONE_MAX.price, 0),
      };
      const sub = o.sub == null ? "" : cleanSub(o.sub);
      if (sub) item.sub = sub;
      items.push(item);
    }
    if (!items.length) return { ok: false, error: "items" };
    if (!no) return { ok: false, error: "no" };
  }

  const total = items.reduce((a, it) => a + it.qty * it.price, 0);
  const clientTotal = clampInt(r.total, 0, STONE_MAX.price * STONE_MAX.items, total);
  return { ok: true, order: { type, id, no, table, items, total, clientTotal, lang } };
}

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
  const head = `▪️ <b>${it.qty}×</b> ${escHtml(it.name)} — ${price}`;
  if (!withSub || !it.sub) return head;
  const subs = it.sub.split("\n").map((l) => `      ↳ <i>${escHtml(l)}</i>`);
  return [head, ...subs].join("\n");
};

/** Сообщение в чат бара: русский для персонала, эмодзи для взгляда издалека. */
export function buildStoneMessage(o: StoneOrder, now = Date.now()): string {
  const table = o.table ? `<b>${escHtml(o.table)}</b>` : "<i>не указан</i>";
  const when = `🕐 ${bkkTime(now)}` + (o.lang === "en" ? " · 🇬🇧 гость говорит по-английски" : "");

  if (o.type === "call") {
    return [
      "🙋 <b>STONE SHOP · ЗОВУТ БАРМЕНА</b>",
      "",
      `🪑 Столик: ${table}`,
      when,
      "",
      "<i>Гость нажал «Позвать бармена» в меню.</i>",
    ].join("\n");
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

  // длинный заказ: сначала прячем состав джойнтов, потом хвост позиций
  const fit = (withSub: boolean, take: number) => {
    const lines = o.items.slice(0, take).map((it) => itemBlock(it, withSub));
    const rest = o.items.length - take;
    if (rest > 0) lines.push(`<i>…и ещё ${rest} поз. — покажет гость</i>`);
    return [...head, ...lines, ...tail].join("\n");
  };
  let msg = fit(true, o.items.length);
  if (msg.length <= STONE_MAX.message) return msg;
  msg = fit(false, o.items.length);
  for (let take = o.items.length - 1; msg.length > STONE_MAX.message && take > 0; take--)
    msg = fit(false, take);
  return msg;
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

export type SendResult = { ok: true } | { ok: false; reason: "telegram" | "network"; detail: string };

export async function sendStoneTelegram(
  cfg: StoneTgConfig,
  text: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SendResult> {
  try {
    const res = await fetchImpl(`https://api.telegram.org/bot${cfg.token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: cfg.chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
        ...(cfg.threadId ? { message_thread_id: cfg.threadId } : {}),
      }),
    });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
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

export async function handleStoneOrder(request: Request, deps: StoneDeps): Promise<Response> {
  const now = (deps.now ?? Date.now)();
  const raw = await request.text().catch(() => "");
  if (!raw || raw.length > STONE_MAX.body)
    return json({ ok: false, delivered: false, reason: "invalid", detail: "body" }, raw ? 413 : 400);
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

  const limited =
    (await deps.tooMany(`stone-${o.type}`, deps.ip, STONE_LIMITS[o.type])) ||
    (o.type === "call" && !!o.table &&
      (await deps.tooMany("stone-call-tbl", o.table.toLowerCase(), STONE_LIMITS.callTable)));
  if (limited) return json({ ok: false, delivered: false, reason: "rate-limited" }, 429);

  // повтор из очереди клиента: сообщение уже у бармена — второй раз не шлём
  const sentKey = o.id ? `stone:sent:${o.type}:${o.id}` : "";
  if (kv && sentKey && (await kv.get(sentKey))) return json({ ok: true, delivered: true, dup: true });

  const cfg = stoneTgConfig(deps.env);
  if (!cfg) {
    if (kv && o.type === "order") await remember(kv, o, now, false, "not-configured");
    return json({ ok: true, delivered: false, reason: "not-configured" });
  }

  const sent = await sendStoneTelegram(cfg, buildStoneMessage(o, now), deps.fetch ?? fetch);
  if (kv) {
    if (o.type === "order") await remember(kv, o, now, sent.ok, sent.ok ? undefined : sent.reason);
    if (sent.ok && sentKey) await kv.put(sentKey, "1", { expirationTtl: 60 * 60 * 24 });
  }
  if (!sent.ok) return json({ ok: false, delivered: false, reason: sent.reason, detail: sent.detail }, 502);
  return json({ ok: true, delivered: true });
}
