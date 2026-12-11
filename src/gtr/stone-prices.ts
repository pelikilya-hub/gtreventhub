// Stone Shop: цена позиции по прайсу меню — сервер не верит цифре клиента.
//
// Прайс один — public/stone/data.js (его же читает меню). Отсюда считаем,
// сколько стоит позиция: шишка × вес, товар (× вес для гаша), джойнт по
// рецепту той же формулой, что price() в public/stone/app.js. Правки пульта
// (#staff) живут только на устройстве, поэтому расхождение не отбиваем, а
// показываем бармену: «⚠️ в прайсе 3 500 ฿».
// @ts-expect-error -- каталог меню: статический ES-модуль без типов, общий с клиентом
import * as menu from "../../public/stone/data.js";

type Opt = { id: string; price?: number };
type Catalog = {
  STRAINS: { id: string; price: number }[];
  PRODUCTS: { id: string; price: number; unit?: string }[];
  WEIGHTS: number[];
  METHODS: Opt[];
  SIZES: Opt[];
  PAPERS: Opt[];
  WRAPS: Opt[];
  FILTERS: Opt[];
  ADDONS: Opt[];
  TOPPINGS: Opt[];
  ROLL_FEE: number;
};
const C = menu as Catalog;

/** Что клиент прислал о позиции, кроме названия и цены. */
export type PriceRef = { kind?: unknown; id?: unknown; g?: unknown; spec?: unknown };

const find = (arr: Opt[], id: unknown) => (typeof id === "string" ? arr.find((x) => x.id === id) : undefined);
const UNIT_W = [0.5, 1, 2, 5]; // веса гаша в шторке (app.js openSheet)
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/** Джойнт по рецепту — та же формула, что price() в app.js. null — рецепт не из меню. */
export function jointPrice(spec: unknown): number | null {
  if (!spec || typeof spec !== "object") return null;
  const s = spec as Record<string, unknown>;
  const method = find(C.METHODS, s.method);
  if (!method || !Array.isArray(s.strains) || !s.strains.length || s.strains.length > 4) return null;
  let p = C.ROLL_FEE + (method.price ?? 0);
  for (const x of s.strains as unknown[]) {
    const r = (x ?? {}) as Record<string, unknown>;
    const st = C.STRAINS.find((y) => y.id === r.id);
    const g = Number(r.g);
    if (!st || !Number.isFinite(g) || g < 0.1 || g > 2) return null;
    p += st.price * g;
  }
  const bong = s.method === "bong";
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  if (!bong) {
    const size = find(C.SIZES, s.size);
    const paper = find(s.method === "blunt" ? C.WRAPS : C.PAPERS, s.paper);
    const filter = find(C.FILTERS, s.filter);
    if (!size || !paper || !filter) return null;
    p += (size.price ?? 0) + (paper.price ?? 0) + (filter.price ?? 0);
    for (const id of list(s.toppings)) {
      const t = find(C.TOPPINGS, id);
      if (!t) return null;
      p += t.price ?? 0;
    }
  }
  for (const id of list(s.addons)) {
    const a = find(C.ADDONS, id);
    if (!a) return null;
    p += a.price ?? 0;
  }
  return Math.round(p);
}

/** Цена одной штуки по прайсу или null, если позицию по прайсу не узнать. */
export function catalogPrice(ref: PriceRef): number | null {
  if (ref.kind === "j") return jointPrice(ref.spec);
  if (typeof ref.id !== "string") return null;
  if (ref.kind === "s") {
    const st = C.STRAINS.find((x) => x.id === ref.id);
    const g = ref.g == null ? 1 : Number(ref.g);
    if (!st || !C.WEIGHTS.some((w) => near(w, g))) return null;
    return Math.round(st.price * g);
  }
  if (ref.kind === "p") {
    const pr = C.PRODUCTS.find((x) => x.id === ref.id);
    if (!pr) return null;
    if (ref.g == null) return pr.price;
    const g = Number(ref.g);
    if (!pr.unit || !UNIT_W.some((w) => near(w, g))) return null;
    return Math.round(pr.price * g);
  }
  return null;
}
