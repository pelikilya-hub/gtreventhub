// Stone Shop — отдельный воркер на stone.bangtaostyle.com.
//
// Меню — та же статика public/stone/, что и на gtrevent.com/stone/. Сборка
// (scripts/build-stone-site.mjs) кладёт её в .output/stone-site/stone/,
// поэтому абсолютные пути вида /stone/app.js работают здесь без правок.
// Корень сайта отдаёт /stone/index.html, адрес в строке остаётся коротким.
//
// Через воркер идут только HTML-входы и API (run_worker_first в
// wrangler.jsonc); остальные файлы Cloudflare отдаёт сам, с заголовками
// из _headers. Так переадресация http→https накрывает каждую страницу, а
// картинки и скрипты не тратят вызовы воркера: со страницы, открытой по
// https, они и так грузятся по https.
//
// Ручка заказов — та же функция handleStoneOrder, что в основном приложении
// (src/gtr/stone-order.ts): одна логика, одни тесты, два места подключения.
// Здесь только проводка: KV этого воркера, IP из заголовка Cloudflare и
// переменные STONE_TG_* из секретов воркера. Фолбэка на служебные чаты GTR
// нет и тут — секретов GTR в этом аккаунте Cloudflare просто не существует.
import { handleStoneOrder, sendStoneTelegram, stoneTgConfig } from "../../src/gtr/stone-order";
import type { KvNs } from "../../src/gtr/kv-ns";

type Limit = { hits: number; windowSec: number };

interface Env {
  ASSETS: { fetch: (req: Request) => Promise<Response> };
  STONE_KV?: KvNs;
  STONE_TG_BOT_TOKEN?: string;
  STONE_TG_CHAT_ID?: string;
  STONE_TG_THREAD_ID?: string;
  /** Ключ служебной ручки настройки Telegram. Нет секрета — нет ручки. */
  STONE_SETUP_KEY?: string;
}

/** Тот же счётчик в фиксированном окне, что tooMany в src/gtr/abuse.ts,
 *  но без зависимостей от TanStack: тот модуль читает заголовки через h3. */
async function tooMany(kv: KvNs | null, bucket: string, who: string, { hits, windowSec }: Limit) {
  if (!kv) return false;
  const slot = Math.floor(Date.now() / (windowSec * 1000));
  const key = `rl:${bucket}:${who}:${slot}`;
  const now = Number((await kv.get(key)) ?? 0);
  if (now >= hits) return true;
  await kv.put(key, String(now + 1), { expirationTtl: Math.max(60, windowSec * 2) });
  return false;
}

// Те же, что в _headers: ответы воркера не должны отличаться от файлов.
const SECURITY: Record<string, string> = {
  "strict-transport-security": "max-age=31536000",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-robots-tag": "noindex, nofollow",
  "content-security-policy": "frame-ancestors 'self'",
  "x-frame-options": "SAMEORIGIN",
};

function withHeaders(res: Response) {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY)) out.headers.set(k, v);
  return out;
}

const isLocal = (host: string) => host === "localhost" || host === "127.0.0.1" || host.endsWith(".localhost");

async function order(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST")
    return withHeaders(new Response("Method Not Allowed", { status: 405, headers: { allow: "POST" } }));

  // Чужой Origin / cross-site, не-JSON и тело больше предела (по заголовку) отбивает
  // сам handleStoneOrder — одинаково здесь и на gtrevent.com/api/stone-order.

  const kv = env.STONE_KV ?? null;
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  const res = await handleStoneOrder(request, {
    env: {
      STONE_TG_BOT_TOKEN: env.STONE_TG_BOT_TOKEN,
      STONE_TG_CHAT_ID: env.STONE_TG_CHAT_ID,
      STONE_TG_THREAD_ID: env.STONE_TG_THREAD_ID,
    },
    kv,
    ip,
    tooMany: (bucket, who, limit) => tooMany(kv, bucket, who, limit),
  });
  return withHeaders(res);
}

// ——— настройка Telegram ———
//
// Владелец кладёт токен бота в секрет STONE_TG_BOT_TOKEN сам (в панели
// Cloudflare), добавляет бота в группу бара — и эта ручка показывает, какой
// это бот и в каких чатах он уже побывал: оттуда берётся id для
// STONE_TG_CHAT_ID. Токен наружу не уходит. POST шлёт в настроенный чат
// проверочное сообщение тем же путём, что и заказы.
// Ручка существует, только пока задан секрет STONE_SETUP_KEY (заголовок
// x-setup-key); после настройки секрет удаляют, и здесь снова 404.

const notFound = () =>
  withHeaders(new Response("Not Found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } }));
const jsonRes = (data: unknown, status = 200) =>
  withHeaders(new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  }));

/** Сравнение без утечки по времени: сравниваем хэши, а не строки. */
async function sameSecret(a: string, b: string) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest("SHA-256", enc.encode(s))));
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < u.length; i++) diff |= u[i] ^ v[i];
  return diff === 0;
}

type TgChat = { id: number; type: string; title?: string; first_name?: string; last_name?: string; username?: string; is_forum?: boolean };
type TgMsg = { chat?: TgChat; message_thread_id?: number; migrate_to_chat_id?: number; is_topic_message?: boolean };
type TgUpdate = {
  message?: TgMsg; edited_message?: TgMsg; channel_post?: TgMsg;
  my_chat_member?: { chat?: TgChat; new_chat_member?: { status?: string } };
};

async function tgSetup(request: Request, env: Env): Promise<Response> {
  const key = (env.STONE_SETUP_KEY || "").trim();
  if (!key || !(await sameSecret(request.headers.get("x-setup-key") || "", key))) return notFound();
  const token = (env.STONE_TG_BOT_TOKEN || "").trim();
  const configured = { token: !!token, chat: !!env.STONE_TG_CHAT_ID, thread: !!env.STONE_TG_THREAD_ID };
  if (!token) return jsonRes({ ok: false, configured, hint: "нет секрета STONE_TG_BOT_TOKEN" });

  if (request.method === "POST") {
    const cfg = stoneTgConfig({ STONE_TG_BOT_TOKEN: token, STONE_TG_CHAT_ID: env.STONE_TG_CHAT_ID, STONE_TG_THREAD_ID: env.STONE_TG_THREAD_ID });
    if (!cfg) return jsonRes({ ok: false, configured, hint: "нет секрета STONE_TG_CHAT_ID" });
    const text = [
      "✅ <b>STONE SHOP · ЧАТ БАРА ПОДКЛЮЧЁН</b>",
      "",
      "Сюда будут приходить заказы со столиков и «🙋 Позвать бармена» из меню stone.bangtaostyle.com.",
    ].join("\n");
    const sent = await sendStoneTelegram(cfg, text);
    return jsonRes({ ...sent, configured }, sent.ok ? 200 : 502);
  }
  if (request.method !== "GET") return withHeaders(new Response("Method Not Allowed", { status: 405, headers: { allow: "GET, POST" } }));

  const call = async (method: string, body: object = {}) => {
    try {
      const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      return (await r.json().catch(() => null)) as { ok?: boolean; description?: string; result?: unknown } | null;
    } catch (e) {
      return { ok: false, description: e instanceof Error ? e.message : "сеть" };
    }
  };
  const me = await call("getMe");
  if (!me?.ok) return jsonRes({ ok: false, configured, bot: null, error: me?.description || "getMe", hint: "токен не подходит" });
  const bot = me.result as { username?: string; first_name?: string };
  const hook = await call("getWebhookInfo");
  const webhook = (hook?.result as { url?: string } | undefined)?.url || null;

  // getUpdates без offset ничего не подтверждает: апдейты лежат у Telegram сутки
  const chats = new Map<number, Record<string, unknown>>();
  let updatesError: string | null = null;
  if (!webhook) {
    const upd = await call("getUpdates", { timeout: 0, allowed_updates: ["message", "edited_message", "channel_post", "my_chat_member"] });
    if (!upd?.ok) updatesError = upd?.description || "getUpdates";
    for (const u of (upd?.result as TgUpdate[] | undefined) ?? []) {
      const m = u.message || u.edited_message || u.channel_post;
      const c = m?.chat || u.my_chat_member?.chat;
      if (!c) continue;
      const prev = chats.get(c.id) ?? {};
      chats.set(c.id, {
        ...prev,
        id: c.id,
        type: c.type,
        title: c.title || [c.first_name, c.last_name].filter(Boolean).join(" ") || c.username || "",
        ...(c.is_forum ? { forum: true } : {}),
        ...(u.my_chat_member?.new_chat_member?.status ? { botStatus: u.my_chat_member.new_chat_member.status } : {}),
        ...(m?.is_topic_message && m.message_thread_id ? { lastThread: m.message_thread_id } : {}),
        ...(m?.migrate_to_chat_id ? { migratedTo: m.migrate_to_chat_id } : {}),
      });
    }
  }
  return jsonRes({
    ok: true,
    configured,
    bot: { username: bot.username, name: bot.first_name },
    webhook,
    chats: [...chats.values()],
    ...(updatesError ? { updatesError } : {}),
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // По открытому http не отдаём ни меню, ни API: гости сидят на общем
    // Wi‑Fi бара. 308 сохраняет метод — POST останется POST.
    if (url.protocol === "http:" && !isLocal(url.hostname)) {
      url.protocol = "https:";
      return withHeaders(new Response(null, { status: 308, headers: { location: url.toString() } }));
    }

    if (url.pathname === "/api/stone-order") return order(request, env);
    if (url.pathname === "/api/stone-tg/setup") return tgSetup(request, env);

    // Корень и /index.html — это меню; адрес в строке остаётся коротким.
    if (url.pathname === "/" || url.pathname === "/index.html") {
      const res = await env.ASSETS.fetch(new Request(new URL("/stone/", url), request));
      return withHeaders(res);
    }

    if (url.pathname === "/stone") {
      url.pathname = "/stone/";
      return withHeaders(new Response(null, { status: 301, headers: { location: url.toString() } }));
    }

    // /stone/ и /stone/index.html — обычные файлы, просто через воркер.
    if (url.pathname.startsWith("/stone/")) return withHeaders(await env.ASSETS.fetch(request));

    return withHeaders(
      new Response("Not Found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } }),
    );
  },
};
