// Stone Shop: заказ или вызов бармена со столика → чат бара в Telegram.
//
// Вся логика — в src/gtr/stone-order.ts (там же тесты на неё). Здесь только
// проводка: KV для журнала и лимитов, IP клиента, переменные окружения.
// Без KV ручка работает: лимиты и журнал молча выключаются, доставка — нет.
import { createFileRoute } from "@tanstack/react-router";

import { getKvNs } from "../gtr/kv-ns";
import { handleStoneOrder } from "../gtr/stone-order";

export const Route = createFileRoute("/api/stone-order")({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        const ns = await getKvNs();
        const { clientIp, tooMany } = await import("../gtr/abuse");
        return handleStoneOrder(request, {
          env: process.env,
          kv: ns,
          ip: clientIp(),
          tooMany: (bucket, who, limit) => tooMany(bucket, who, limit, ns),
        });
      },
    },
  },
});
