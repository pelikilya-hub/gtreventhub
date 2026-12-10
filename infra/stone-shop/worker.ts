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
import { handleStoneOrder, STONE_MAX } from "../../src/gtr/stone-order";
import type { KvNs } from "../../src/gtr/kv-ns";

type Limit = { hits: number; windowSec: number };

interface Env {
  ASSETS: { fetch: (req: Request) => Promise<Response> };
  STONE_KV?: KvNs;
  STONE_TG_BOT_TOKEN?: string;
  STONE_TG_CHAT_ID?: string;
  STONE_TG_THREAD_ID?: string;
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

const json = (status: number, data: unknown) =>
  withHeaders(
    new Response(JSON.stringify(data), {
      status,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    }),
  );

const isLocal = (host: string) => host === "localhost" || host === "127.0.0.1" || host.endsWith(".localhost");

async function order(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method !== "POST")
    return withHeaders(new Response("Method Not Allowed", { status: 405, headers: { allow: "POST" } }));

  // Заказы — только со своей страницы. Без этой проверки любой сайт мог бы
  // слать «простые» POST (text/plain, без preflight) из браузеров своих
  // посетителей: каждый со своим IP, мимо лимитов по адресу.
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if ((origin && origin !== url.origin) || site === "cross-site")
    return json(403, { ok: false, delivered: false, reason: "invalid", detail: "origin" });

  // Тело больше предела отбиваем по заголовку, не читая его в память.
  const len = Number(request.headers.get("content-length") ?? "0");
  if (len > STONE_MAX.body) return json(413, { ok: false, delivered: false, reason: "invalid", detail: "body" });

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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // По открытому http не отдаём ни меню, ни API: гости сидят на общем
    // Wi‑Fi бара. 308 сохраняет метод — POST останется POST.
    if (url.protocol === "http:" && !isLocal(url.hostname)) {
      url.protocol = "https:";
      return withHeaders(new Response(null, { status: 308, headers: { location: url.toString() } }));
    }

    if (url.pathname === "/api/stone-order") return order(request, env, url);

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
