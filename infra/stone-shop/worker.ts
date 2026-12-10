// Stone Shop — отдельный воркер на stone.bangtaostyle.com.
//
// Меню — та же статика public/stone/, что и на gtrevent.com/stone/. Сборка
// (scripts/build-stone-site.mjs) кладёт её в .output/stone-site/stone/,
// поэтому абсолютные пути вида /stone/app.js работают здесь без правок.
// Корень сайта отдаёт /stone/index.html, адрес в строке остаётся коротким.
//
// Ручка заказов — та же функция handleStoneOrder, что в основном приложении
// (src/gtr/stone-order.ts): одна логика, одни тесты, два места подключения.
// Здесь только проводка: KV этого воркера, IP из заголовка Cloudflare и
// переменные STONE_TG_* из секретов воркера. Фолбэка на служебные чаты GTR
// нет и тут — секретов GTR в этом аккаунте Cloudflare просто не существует.
import { handleStoneOrder } from "../../src/gtr/stone-order";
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

const SECURITY: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-robots-tag": "noindex, nofollow",
};

function withHeaders(res: Response, extra: Record<string, string> = {}) {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries({ ...SECURITY, ...extra })) out.headers.set(k, v);
  return out;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/stone-order") {
      if (request.method !== "POST")
        return withHeaders(new Response("Method Not Allowed", { status: 405, headers: { allow: "POST" } }));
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

    // Корень и /index.html — это меню. Остальное, чего нет среди файлов,
    // сюда не доходит: статику Cloudflare отдаёт до запуска воркера.
    if (url.pathname === "/" || url.pathname === "/index.html") {
      const res = await env.ASSETS.fetch(new Request(new URL("/stone/", url), request));
      return withHeaders(res);
    }

    return withHeaders(new Response("Not Found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } }));
  },
};
