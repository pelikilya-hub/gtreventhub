// Stone Shop: заказ со столика → бармену в Telegram.
//
// Держим три конца: вход режется и пересчитывается сервером, текст для
// бармена экранирован и читается, а обработчик честно говорит, дошёл ли
// заказ, — и никогда не шлёт в чаты GTR.
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildStoneMessage,
  composeStoneMessage,
  bkkDay,
  handleStoneOrder,
  parseStoneOrder,
  STONE_LIMITS,
  STONE_MAX,
  stoneTgConfig,
  tableKey,
  thb,
  type StoneDeps,
  type StoneOrder,
  type StoneRecord,
} from "../stone-order";

const kv = (store: Record<string, string> = {}) => ({
  store,
  get: async (k: string) => store[k] ?? null,
  put: async (k: string, v: string) => {
    store[k] = v;
  },
  delete: async (k: string) => {
    delete store[k];
  },
  list: async () => ({ keys: [], list_complete: true }),
});

const order = (o: Partial<StoneOrder> = {}): StoneOrder => ({
  type: "order",
  id: "o1",
  no: "482",
  table: "7",
  items: [{ name: "Blue Dream · 1 г", qty: 1, price: 450 }],
  total: 450,
  clientTotal: 450,
  lang: "ru",
  ...o,
});

const req = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("https://x.test/api/stone-order", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

// рецепт джойнта: 50 сбор + Gelato 0.6 г × 650 + King Size 20 = 460 ฿ по прайсу
const SPEC = { method: "cone", size: "ks", paper: "rice", filter: "crutch", strains: [{ id: "gelato-41", g: 0.6 }], addons: [], toppings: [] };

const payload = {
  type: "order",
  id: "o1700000000000-482",
  no: "482",
  table: "7 у бассейна",
  lang: "ru",
  total: 1150,
  items: [
    { name: "Blue Dream · 1 г", qty: 1, price: 450, kind: "s", id: "blue-dream", g: 1 },
    { name: "Mango Smoothie", qty: 2, price: 120, kind: "p", id: "d-mango" },
    { name: "Джойнт «Луна»", qty: 1, price: 460, sub: "Сорта: Gelato 0.6 г\nБумага: Рисовая", kind: "j", spec: SPEC },
  ],
};

// 10.12.2026 23:41 по Бангкоку
const NOW = Date.UTC(2026, 11, 10, 16, 41);

const tgOk = () =>
  vi.fn(async (_url: string, _init: RequestInit) =>
    new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 }),
  );

const ENV = { STONE_TG_BOT_TOKEN: "stone-token", STONE_TG_CHAT_ID: "-100777" };

// store — журнал KV по умолчанию, чтобы читать его без проверок на null
const deps = (over: Partial<StoneDeps> = {}) => {
  const k = kv();
  return {
    env: ENV as Record<string, string | undefined>,
    kv: k as StoneDeps["kv"],
    ip: "1.2.3.4",
    tooMany: async () => false,
    now: () => NOW,
    ...over,
    store: k.store,
  };
};

// Счётчик в фиксированном окне, как tooMany в abuse.ts и в воркере, — в памяти.
const memLimiter = () => {
  const hits = new Map<string, number>();
  const tooMany: StoneDeps["tooMany"] = async (bucket, who, { hits: max }) => {
    const key = `${bucket}:${who}`;
    const n = hits.get(key) ?? 0;
    if (n >= max) return true;
    hits.set(key, n + 1);
    return false;
  };
  return { tooMany, hits };
};

const call = (table: string) => ({ type: "call", table, lang: "ru" });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("разбор заказа", () => {
  it("режет количество, цену и длину строк, итог считает сам", () => {
    const r = parseStoneOrder({
      type: "order",
      no: "12<3>",
      table: "x".repeat(200),
      total: 5,
      items: [
        { name: "a".repeat(500), qty: 999, price: -40 },
        { name: "Joint", qty: 0, price: 99_999_999 },
        { name: "Lassi", qty: "2", price: "180.4" },
      ],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const o = r.order;
    expect(o.no).toBe("123");
    expect(o.table).toHaveLength(STONE_MAX.table);
    expect(o.items[0]).toMatchObject({ qty: STONE_MAX.qty, price: 0 });
    expect(o.items[0].name).toHaveLength(STONE_MAX.name);
    expect(o.items[1]).toMatchObject({ qty: 1, price: STONE_MAX.price });
    expect(o.items[2]).toMatchObject({ qty: 2, price: 180 });
    // цифре клиента не верим, но запоминаем для сверки
    expect(o.total).toBe(STONE_MAX.price + 360);
    expect(o.clientTotal).toBe(5);
  });

  it("выкидывает пустые позиции, управляющие и bidi-символы", () => {
    const r = parseStoneOrder({
      type: "order",
      no: "1",
      table: "  7‮  \n\tу бара\u0000 ",
      items: [{ name: "   " }, null, "x", { name: "Run​tz\u0007", qty: 1, price: 10 }],
    });
    expect(r.ok && r.order.items).toEqual([{ name: "Runtz", qty: 1, price: 10, unlisted: true }]);
    expect(r.ok && r.order.table).toBe("7 у бара");
  });

  it("ограничивает число позиций и строки состава", () => {
    const items = Array.from({ length: 60 }, (_, i) => ({ name: `#${i}`, qty: 1, price: 1 }));
    const sub = Array.from({ length: 20 }, (_, i) => `строка ${i}`).join("\n");
    const r = parseStoneOrder({ type: "order", no: "1", items: [{ name: "J", sub }, ...items] });
    expect(r.ok && r.order.items).toHaveLength(STONE_MAX.items);
    expect(r.ok && r.order.items[0].sub?.split("\n")).toHaveLength(STONE_MAX.subLines);
    // отрезанное не теряется молча: 61 позиция − 40 = 21 в счётчике
    expect(r.ok && r.order.dropped).toBe(61 - STONE_MAX.items);
  });

  it("сверяет цены с прайсом меню: шишка × вес, товар, гаш × вес, джойнт по рецепту", () => {
    const r = parseStoneOrder({
      type: "order",
      no: "1",
      items: [
        { name: "OG Kush · 7 г", qty: 1, price: 7, kind: "s", id: "og-kush", g: 7 },
        { name: "Blue Dream · 1 г", qty: 1, price: 450, kind: "s", id: "blue-dream", g: 1 },
        { name: "Kief · 2 г", qty: 1, price: 700, kind: "p", id: "h-kief", g: 2 },
        { name: "Джойнт", qty: 1, price: 1, kind: "j", spec: SPEC },
        { name: "Подделка", qty: 1, price: 5, kind: "s", id: "no-such" },
        { name: "Без вида", qty: 1, price: 5 },
      ],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [og, bd, kief, j, fake, bare] = r.order.items;
    expect(og.list).toBeGreaterThan(7);
    expect(bd.list).toBeUndefined();
    expect(bd.unlisted).toBeUndefined();
    expect(kief.list).toBeUndefined();
    expect(j.list).toBe(460);
    expect(fake.unlisted).toBe(true);
    expect(bare.unlisted).toBe(true);
    const msg = buildStoneMessage(r.order, NOW);
    expect(msg).toContain(`OG Kush · 7 г — <b>${thb(7)}</b> ⚠️ <i>в прайсе ${thb(og.list ?? 0)}</i>`);
    expect(msg).toContain(`Подделка — <b>${thb(5)}</b> ⚠️ <i>нет в прайсе</i>`);
    expect(msg).toContain("Цена не по прайсу у 4 поз.");
  });

  it("состав без переносов делится по « · »", () => {
    const r = parseStoneOrder({ type: "order", no: "1", items: [{ name: "J", sub: "Gelato 1 г · RAW · Стекло" }] });
    expect(r.ok && r.order.items[0].sub).toBe("Gelato 1 г\nRAW\nСтекло");
  });

  it("отказывает без типа, без позиций и без номера", () => {
    expect(parseStoneOrder(null)).toEqual({ ok: false, error: "body" });
    expect(parseStoneOrder([1])).toEqual({ ok: false, error: "body" });
    expect(parseStoneOrder({ type: "pizza" })).toEqual({ ok: false, error: "type" });
    expect(parseStoneOrder({ type: "order", no: "1", items: [] })).toEqual({ ok: false, error: "items" });
    expect(parseStoneOrder({ type: "order", items: [{ name: "a" }] })).toEqual({ ok: false, error: "no" });
  });

  it("вызов бармена не требует позиций и номера", () => {
    const r = parseStoneOrder({ type: "call", table: "12", lang: "en", items: [{ name: "x" }] });
    expect(r.ok && r.order).toMatchObject({ type: "call", table: "12", lang: "en", items: [], total: 0 });
  });
});

describe("сообщение бармену", () => {
  it("экранирует HTML во всех полях гостя", () => {
    const msg = buildStoneMessage(
      order({
        no: "9",
        table: "<b>VIP</b> & co",
        items: [{ name: "<script>alert(1)</script>", qty: 1, price: 100, sub: "a < b & c > d" }],
        total: 100,
        clientTotal: 100,
      }),
      NOW,
    );
    expect(msg).toContain("&lt;b&gt;VIP&lt;/b&gt; &amp; co");
    expect(msg).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(msg).toContain("a &lt; b &amp; c &gt; d");
    expect(msg).not.toContain("<script>");
    expect(msg).not.toContain("<b>VIP");
  });

  it("номер, столик, время по Бангкоку, позиции qty×цена, состав джойнта, итог", () => {
    const p = parseStoneOrder(payload);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    const msg = buildStoneMessage(p.order, NOW);
    expect(msg).toContain("ЗАКАЗ #482");
    expect(msg).toContain("🪑 Столик: <b>7 у бассейна</b>");
    expect(msg).toContain("🕐 23:41");
    expect(msg).toContain(`<b>2×</b> Mango Smoothie — ${thb(120)} × 2 = <b>${thb(240)}</b>`);
    expect(msg).toContain(`<b>1×</b> Blue Dream · 1 г — <b>${thb(450)}</b>`);
    expect(msg).toContain("↳ <i>Сорта: Gelato 0.6 г</i>");
    expect(msg).toContain("↳ <i>Бумага: Рисовая</i>");
    expect(msg).toContain(`ИТОГО: ${thb(1150)}`);
    expect(thb(1630)).toBe("1 630 ฿");
    // сумма совпала и цены по прайсу — сверка не нужна
    expect(msg).not.toContain("сверьте");
    expect(msg).not.toContain("⚠️");
  });

  it("гость на английском и расхождение суммы подсвечены", () => {
    const msg = buildStoneMessage(order({ lang: "en", clientTotal: 300 }), NOW);
    expect(msg).toContain("🇬🇧");
    expect(msg).toContain(`гость видел ${thb(300)}`);
  });

  it("вызов бармена — отдельный короткий текст", () => {
    const msg = buildStoneMessage(order({ type: "call", items: [], table: "12" }), NOW);
    expect(msg).toContain("ЗОВУТ БАРМЕНА");
    expect(msg).toContain("Столик: <b>12</b>");
    expect(msg).not.toContain("ИТОГО");
    expect(buildStoneMessage(order({ type: "call", items: [], table: "" }), NOW)).toContain("не указан");
  });

  it("огромный заказ влезает в лимит Telegram", () => {
    const items = Array.from({ length: STONE_MAX.items }, (_, i) => ({
      name: `${"Позиция ".repeat(9)}${i}`.slice(0, STONE_MAX.name),
      qty: 3,
      price: 1234,
      sub: Array.from({ length: 8 }, () => "я".repeat(110)).join("\n"),
    }));
    const msg = buildStoneMessage(order({ items, total: 0 }), NOW);
    expect(msg.length).toBeLessThanOrEqual(STONE_MAX.message);
    expect(msg).toContain("ИТОГО");
    expect(msg).toMatch(/и ещё \d+ поз\./);
  });

  it("позиции сверх лимита и урезанное количество видны бармену", () => {
    const items = Array.from({ length: 50 }, (_, i) => ({ name: `#${i}`, qty: i === 0 ? 80 : 1, price: 10 }));
    const r = parseStoneOrder({ type: "order", no: "5", items });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.order).toMatchObject({ dropped: 10, clamped: 1 });
    const { text, cut } = composeStoneMessage(r.order, NOW);
    expect(cut).toBe(true);
    expect(text).toContain("…и ещё 10 поз. — покажет гость");
    expect(text).toContain(`У 1 поз. количество больше ${STONE_MAX.qty}`);
  });
});

describe("конфиг Telegram", () => {
  it("токен с фолбэком, чат — только свой", () => {
    expect(stoneTgConfig({ STONE_TG_CHAT_ID: "-1", TELEGRAM_BOT_TOKEN: "gtr" })).toEqual({ token: "gtr", chatId: "-1" });
    expect(stoneTgConfig({ STONE_TG_BOT_TOKEN: "s", TELEGRAM_CHAT_ID: "-100gtr" })).toBeNull();
    expect(stoneTgConfig({ STONE_TG_CHAT_ID: "-1" })).toBeNull();
    expect(stoneTgConfig({ ...ENV, STONE_TG_THREAD_ID: "42" })).toMatchObject({ threadId: 42 });
  });

  it("чат GTR, вписанный по ошибке как чат бара, не принимается", () => {
    expect(stoneTgConfig({ STONE_TG_BOT_TOKEN: "s", STONE_TG_CHAT_ID: "-100gtr", TELEGRAM_CHAT_ID: "-100gtr" })).toBeNull();
  });
});

describe("ручка /api/stone-order", () => {
  it("доставлено: шлёт в чат бара, пишет журнал дня", async () => {
    const f = tgOk();
    const d = deps({ fetch: f as unknown as typeof fetch });
    const res = await handleStoneOrder(req(payload), d);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, delivered: true });

    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://api.telegram.org/botstone-token/sendMessage");
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body).toMatchObject({ chat_id: "-100777", parse_mode: "HTML" });
    expect(String(body.text)).toContain("ЗАКАЗ #482");

    const log = JSON.parse(d.store[`stone:orders:${bkkDay(NOW)}`]) as StoneRecord[];
    expect(bkkDay(NOW)).toBe("2026-12-10");
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ no: "482", table: "7 у бассейна", total: 1150, delivered: true });
  });

  it("повтор из очереди с тем же id не дублирует сообщение", async () => {
    const f = tgOk();
    const d = deps({ fetch: f as unknown as typeof fetch });
    await handleStoneOrder(req(payload), d);
    const again = await handleStoneOrder(req(payload), d);
    expect(await again.json()).toEqual({ ok: true, delivered: true, dup: true });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("группа стала супергруппой: заказ уходит на новый id чата", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const f = vi.fn(async (_url: string, init: RequestInit) => {
      const chat = (JSON.parse(String(init.body)) as { chat_id: string }).chat_id;
      return chat === "-100777"
        ? new Response(JSON.stringify({ ok: false, error_code: 400, description: "Bad Request: group chat was upgraded to a supergroup chat", parameters: { migrate_to_chat_id: -1009999 } }), { status: 400 })
        : new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
    });
    const d = deps({ fetch: f as unknown as typeof fetch });
    const res = await handleStoneOrder(req(payload), d);
    expect(await res.json()).toEqual({ ok: true, delivered: true });
    expect(f).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(f.mock.calls[1][1].body))).toMatchObject({ chat_id: "-1009999" });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("-1009999"));
    warn.mockRestore();
  });

  it("ошибка Telegram: 502 с причиной, заказ в журнале как недоставленный", async () => {
    const f = vi.fn(async () =>
      new Response(JSON.stringify({ ok: false, description: "Bad Request: chat not found" }), { status: 400 }),
    );
    const d = deps({ fetch: f as unknown as typeof fetch });
    const res = await handleStoneOrder(req(payload), d);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      ok: false,
      delivered: false,
      reason: "telegram",
      detail: "Bad Request: chat not found",
    });
    const log = JSON.parse(d.store[`stone:orders:2026-12-10`]) as StoneRecord[];
    expect(log[0]).toMatchObject({ delivered: false, reason: "telegram" });

    // повтор после починки обновляет ту же запись, а не плодит новую
    const ok = await handleStoneOrder(req(payload), { ...d, fetch: tgOk() as unknown as typeof fetch });
    expect(await ok.json()).toEqual({ ok: true, delivered: true });
    const log2 = JSON.parse(d.store[`stone:orders:2026-12-10`]) as StoneRecord[];
    expect(log2).toHaveLength(1);
    expect(log2[0].delivered).toBe(true);
  });

  it("сеть до Telegram упала — причина network", async () => {
    const f = vi.fn(async () => {
      throw new Error("ECONNRESET");
    });
    const res = await handleStoneOrder(req(payload), deps({ fetch: f as unknown as typeof fetch }));
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ ok: false, delivered: false, reason: "network" });
  });

  it("не настроено: ok без доставки, в Telegram не ходит, чат GTR не берёт", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    const d = deps({ env: { TELEGRAM_BOT_TOKEN: "gtr-token", TELEGRAM_CHAT_ID: "-100gtr" } });
    const res = await handleStoneOrder(req(payload), d);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, delivered: false, reason: "not-configured" });
    expect(f).not.toHaveBeenCalled();
    const log = JSON.parse(d.store[`stone:orders:2026-12-10`]) as StoneRecord[];
    expect(log[0]).toMatchObject({ delivered: false, reason: "not-configured" });
  });

  it("без KV доставка работает, журнал просто не пишется", async () => {
    const f = tgOk();
    const res = await handleStoneOrder(req(payload), deps({ kv: null, fetch: f as unknown as typeof fetch }));
    expect(await res.json()).toEqual({ ok: true, delivered: true });
  });

  it("токен бота с фолбэком на TELEGRAM_BOT_TOKEN", async () => {
    const f = tgOk();
    await handleStoneOrder(
      req(payload),
      deps({ env: { TELEGRAM_BOT_TOKEN: "gtr-token", STONE_TG_CHAT_ID: "-100777" }, fetch: f as unknown as typeof fetch }),
    );
    expect(f.mock.calls[0][0]).toBe("https://api.telegram.org/botgtr-token/sendMessage");
  });

  it("вызов бармена: лимит по адресу и по столику, журнал заказов не трогает", async () => {
    const f = tgOk();
    const seen: string[] = [];
    const d = deps({
      fetch: f as unknown as typeof fetch,
      tooMany: async (bucket: string, who: string) => {
        seen.push(`${bucket}:${who}`);
        return false;
      },
    });
    const res = await handleStoneOrder(req({ type: "call", table: "VIP-3", lang: "en", id: "c1" }), d);
    expect(await res.json()).toEqual({ ok: true, delivered: true });
    // столик считается вместе с адресом и в нормальной форме
    expect(seen).toEqual(["stone-call:1.2.3.4", "stone-call-tbl:1.2.3.4|vip3"]);
    expect(String(JSON.parse(String(f.mock.calls[0][1].body)).text)).toContain("ЗОВУТ БАРМЕНА");
    expect(Object.keys(d.store).some((k) => k.startsWith("stone:orders:"))).toBe(false);
  });

  it("лимит исчерпан — 429 и ни одного сообщения", async () => {
    const f = vi.fn();
    const res = await handleStoneOrder(
      req(payload),
      deps({ fetch: f as unknown as typeof fetch, tooMany: async () => true }),
    );
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ ok: false, delivered: false, reason: "rate-limited", scope: "ip" });
    expect(f).not.toHaveBeenCalled();
  });

  it("429 говорит, чей лимит: scope ip — сервис занят, scope table — бармен уже в курсе", async () => {
    const f = vi.fn();
    const only = (bucket: string) => async (b: string) => b === bucket;

    // адрес исчерпан: заказ и вызов — scope ip, до счётчика столика дело не доходит
    const seen: string[] = [];
    const ipOut = deps({
      fetch: f as unknown as typeof fetch,
      tooMany: async (b: string) => (seen.push(b), true),
    });
    const r1 = await handleStoneOrder(req(payload), ipOut);
    expect(r1.status).toBe(429);
    expect(await r1.json()).toEqual({ ok: false, delivered: false, reason: "rate-limited", scope: "ip" });
    const r2 = await handleStoneOrder(req(call("7")), ipOut);
    expect(await r2.json()).toEqual({ ok: false, delivered: false, reason: "rate-limited", scope: "ip" });
    expect(seen).toEqual(["stone-order", "stone-call"]);

    // исчерпан только столик — scope table
    const r3 = await handleStoneOrder(
      req(call("7")),
      deps({ fetch: f as unknown as typeof fetch, tooMany: only("stone-call-tbl") }),
    );
    expect(r3.status).toBe(429);
    expect(await r3.json()).toEqual({ ok: false, delivered: false, reason: "rate-limited", scope: "table" });

    // счётчик столика заказы не трогает
    const r4 = await handleStoneOrder(
      req(payload),
      deps({ fetch: tgOk() as unknown as typeof fetch, tooMany: only("stone-call-tbl") }),
    );
    expect(r4.status).toBe(200);
    expect(f).not.toHaveBeenCalled();
  });

  it("вызовы столика считаются по адресу + столику: с чужого адреса их не исчерпать", async () => {
    const lim = memLimiter();
    const f = tgOk();
    const at = (ip: string) => deps({ ip, fetch: f as unknown as typeof fetch, tooMany: lim.tooMany });
    const n = STONE_LIMITS.callTable.hits;

    // чужак с другого адреса выбирает все вызовы «VIP-3»…
    for (let i = 0; i < n; i++) expect((await handleStoneOrder(req(call("VIP-3")), at("6.6.6.6"))).status).toBe(200);
    const stranger = await handleStoneOrder(req(call("vip 3")), at("6.6.6.6"));
    expect(stranger.status).toBe(429);
    expect(await stranger.json()).toMatchObject({ reason: "rate-limited", scope: "table" });

    // …а гость за столиком всё равно дозовётся
    const guest = await handleStoneOrder(req(call("VIP-3")), at("1.2.3.4"));
    expect(guest.status).toBe(200);
    expect(await guest.json()).toEqual({ ok: true, delivered: true });

    // другой столик с того же адреса — свой счётчик
    expect((await handleStoneOrder(req(call("8")), at("6.6.6.6"))).status).toBe(200);
    expect(f).toHaveBeenCalledTimes(n + 2);

    // лимит по адресу остался: перебор названий столика не помогает
    const flood = memLimiter();
    const ipMax = STONE_LIMITS.call.hits;
    const d = deps({ ip: "6.6.6.6", fetch: tgOk() as unknown as typeof fetch, tooMany: flood.tooMany });
    for (let i = 0; i < ipMax; i++) expect((await handleStoneOrder(req(call(`T${i}`)), d)).status).toBe(200);
    const over = await handleStoneOrder(req(call("T-new")), d);
    expect(over.status).toBe(429);
    expect(await over.json()).toMatchObject({ scope: "ip" });
    // исчерпанный адрес не заводит в KV новых счётчиков столика
    expect(flood.hits.has("stone-call-tbl:6.6.6.6|tnew")).toBe(false);
  });

  it("нормальная форма столика: регистр, пробелы, знаки и ширина не важны", () => {
    expect(tableKey("VIP-3")).toBe("vip3");
    expect(tableKey("vip 3")).toBe("vip3");
    expect(tableKey("#Vip.3")).toBe("vip3");
    expect(tableKey("ＶＩＰ３")).toBe("vip3");
    expect(tableKey("Стол 7")).toBe(tableKey("стол-7"));
    expect(tableKey("7")).not.toBe(tableKey("8"));
    // из одних знаков — остаётся как есть, а не пустая строка
    expect(tableKey("--")).toBe("--");
  });

  it("мусор на входе — 400/413 без похода в Telegram", async () => {
    const f = vi.fn();
    const d = deps({ fetch: f as unknown as typeof fetch });
    expect((await handleStoneOrder(req("{oops"), d)).status).toBe(400);
    expect((await handleStoneOrder(req({ type: "order", no: "1", items: [] }), d)).status).toBe(400);
    expect((await handleStoneOrder(req("x".repeat(STONE_MAX.body + 1)), d)).status).toBe(413);
    expect(f).not.toHaveBeenCalled();
  });

  it("предел тела — в байтах UTF-8, а не в символах", async () => {
    const f = tgOk();
    const d = deps({ fetch: f as unknown as typeof fetch });
    // 20 000 «я» — 20 000 символов, но 40 000 байт: больше предела
    const heavy = JSON.stringify({ ...payload, table: "я".repeat(20_000) });
    expect(heavy.length).toBeLessThan(STONE_MAX.body);
    expect(new TextEncoder().encode(heavy).length).toBeGreaterThan(STONE_MAX.body);
    const res = await handleStoneOrder(req(heavy), d);
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ ok: false, delivered: false, reason: "invalid", detail: "body" });
    expect(f).not.toHaveBeenCalled();

    // ровно на пределе по байтам — проходит, кириллица читается целой
    const base = JSON.stringify({ ...payload, id: "o-edge", pad: "" });
    const pad = "я".repeat(Math.floor((STONE_MAX.body - new TextEncoder().encode(base).length) / 2));
    const edge = JSON.stringify({ ...payload, id: "o-edge", pad });
    expect(new TextEncoder().encode(edge).length).toBeLessThanOrEqual(STONE_MAX.body);
    const ok = await handleStoneOrder(req(edge), d);
    expect(ok.status).toBe(200);
    expect(String(JSON.parse(String(f.mock.calls[0][1].body)).text)).toContain("7 у бассейна");
  });

  it("тело без Content-Length (поток) режется на пределе, не дочитывая до конца", async () => {
    const f = vi.fn();
    let pulled = 0;
    // бесконечный поток: если бы ручка читала его целиком, тест бы не кончился
    const endless = new ReadableStream<Uint8Array>({
      pull(c) {
        pulled++;
        c.enqueue(new Uint8Array(4096).fill(0x20));
      },
    });
    const r = new Request("https://x.test/api/stone-order", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: endless,
      duplex: "half",
    } as RequestInit);
    expect(r.headers.get("content-length")).toBeNull();
    const res = await handleStoneOrder(r, deps({ fetch: f as unknown as typeof fetch }));
    expect(res.status).toBe(413);
    expect(pulled).toBeLessThan(STONE_MAX.body / 4096 + 4);
    expect(f).not.toHaveBeenCalled();
  });

  it("чужой сайт и не-JSON отбиваются до разбора; тело больше предела — по заголовку", async () => {
    const f = vi.fn();
    const d = deps({ fetch: f as unknown as typeof fetch });
    expect((await handleStoneOrder(req(payload, { origin: "https://evil.example" }), d)).status).toBe(403);
    expect((await handleStoneOrder(req(payload, { "sec-fetch-site": "cross-site" }), d)).status).toBe(403);
    expect((await handleStoneOrder(req(payload, { origin: "null" }), d)).status).toBe(403);
    expect((await handleStoneOrder(req(payload, { "content-type": "text/plain" }), d)).status).toBe(415);
    expect((await handleStoneOrder(req(payload, { "content-length": String(STONE_MAX.body + 1) }), d)).status).toBe(413);
    expect(f).not.toHaveBeenCalled();
    // своя страница (тот же хост, в том числе за прокси) — проходит
    const ok = await handleStoneOrder(req(payload, { origin: "https://x.test", "sec-fetch-site": "same-origin" }), { ...d, fetch: tgOk() as unknown as typeof fetch });
    expect(ok.status).toBe(200);
    const proxied = await handleStoneOrder(
      req({ ...payload, id: "o2" }, { origin: "https://bar.example", "x-forwarded-host": "bar.example" }),
      { ...d, fetch: tgOk() as unknown as typeof fetch },
    );
    expect(proxied.status).toBe(200);
  });

  it("сбой записи в KV после отправки не даёт 500 и не дублирует заказ при повторе", async () => {
    const f = tgOk();
    const store: Record<string, string> = {};
    const flaky = {
      ...kv(store),
      put: async (k: string, v: string) => {
        if (k.startsWith("stone:orders:")) throw new Error("KV PUT failed: 429");
        store[k] = v;
      },
    };
    const d = deps({ kv: flaky as StoneDeps["kv"], fetch: f as unknown as typeof fetch });
    const first = await handleStoneOrder(req(payload), d);
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ ok: true, delivered: true });
    const again = await handleStoneOrder(req(payload), d);
    expect(await again.json()).toEqual({ ok: true, delivered: true, dup: true });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("сбой счётчика лимитов в KV не мешает доставке", async () => {
    const f = tgOk();
    const res = await handleStoneOrder(
      req(payload),
      deps({
        fetch: f as unknown as typeof fetch,
        tooMany: async () => {
          throw new Error("KV 429");
        },
      }),
    );
    expect(res.status).toBe(200);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("тот же заказ уже в пути (две вкладки) — 409, в Telegram не идёт; неудача снимает метку", async () => {
    const f = tgOk();
    const d = deps({ fetch: f as unknown as typeof fetch });
    d.store[`stone:sent:order:${payload.id}`] = "pending";
    const res = await handleStoneOrder(req(payload), d);
    expect(res.status).toBe(409);
    expect(f).not.toHaveBeenCalled();

    const bad = vi.fn(async () => new Response(JSON.stringify({ ok: false, description: "x" }), { status: 400 }));
    const d2 = deps({ fetch: bad as unknown as typeof fetch });
    await handleStoneOrder(req(payload), d2);
    expect(d2.store[`stone:sent:order:${payload.id}`]).toBeUndefined();
  });

  it("длинный заказ: доставлено, но partial — гостю показать номер", async () => {
    const items = Array.from({ length: 45 }, (_, i) => ({ name: `#${i}`, qty: 1, price: 10 }));
    const res = await handleStoneOrder(
      req({ ...payload, id: "o-long", items, total: 450 }),
      deps({ fetch: tgOk() as unknown as typeof fetch }),
    );
    expect(await res.json()).toEqual({ ok: true, delivered: true, partial: true });
  });
});
