// Собирает статику Stone Shop для воркера stone-shop (infra/stone-shop).
//
//   node scripts/build-stone-site.mjs              — из коммита HEAD
//   node scripts/build-stone-site.mjs <ref>        — из любого коммита
//   node scripts/build-stone-site.mjs --worktree   — из рабочей копии
//                                                    (для локальной проверки)
//
// По умолчанию — из коммита: в рабочей копии может лежать недоделанное,
// а выкатывается то, что закоммичено и проверено.
//
// Результат — .output/stone-site/: stone/… с теми же путями /stone/…, что
// на gtrevent.com, плюс файлы из public/, на которые меню ссылается от
// корня (шрифты /fonts/g/…). Сборка падает, если ссылка от корня ведёт
// в никуда: 10.12.2026 первая выкатка уехала без шрифтов именно так.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, rmSync, writeFileSync, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = join(root, ".output/stone-site");
const args = process.argv.slice(2);
const worktree = args.includes("--worktree");
const ref = worktree ? null : args.find((a) => !a.startsWith("--")) ?? "HEAD";

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

/** Достать пути из public/ (из коммита или рабочей копии) в out без префикса public/. */
function take(paths) {
  if (!paths.length) return;
  if (ref) {
    const tar = execFileSync("git", ["archive", "--format=tar", ref, ...paths.map((p) => `public/${p}`)], {
      cwd: root,
      maxBuffer: 256 << 20,
    });
    execFileSync("tar", ["-x", "-C", out, "--strip-components=1"], { input: tar });
  } else {
    for (const p of paths) {
      const dst = join(out, p);
      mkdirSync(dirname(dst), { recursive: true });
      cpSync(join(root, "public", p), dst, { recursive: true });
    }
  }
}

take(["stone"]);
const stoneDir = join(out, "stone");
if (!existsSync(join(stoneDir, "index.html"))) throw new Error(`нет ${stoneDir}/index.html`);

// Ссылки от корня: url(/…) в CSS, href/src="/…" в HTML, строки "/…" в JS.
// Всё под /stone/ уже здесь; остальное (шрифты) берём из public/.
const files = readdirSync(stoneDir, { recursive: true }).map(String);
const REF = /(?:url\(\s*["']?|["'`])\/((?!\/)[A-Za-z0-9_\-./]+\.(?:woff2?|ttf|otf|png|jpe?g|webp|avif|gif|svg|ico|mp3|ogg|wav|webmanifest|json|css|m?js))(?=["'`)?#\s])/g;
const refs = new Set();
for (const f of files) {
  if (!/\.(css|html|m?js|webmanifest)$/.test(f)) continue;
  const text = readFileSync(join(stoneDir, f), "utf8");
  for (const m of text.matchAll(REF)) refs.add(m[1]);
}
const outside = [...refs].filter((p) => !p.startsWith("stone/") && !p.startsWith("api/"));
take(outside);

const missing = [...refs].filter((p) => !p.startsWith("api/") && !existsSync(join(out, p)));
if (missing.length) {
  throw new Error(`меню ссылается на файлы, которых нет в сборке:\n  /${missing.join("\n  /")}`);
}

// Заголовки для файлов: Cloudflare отдаёт их до воркера. HTML-входы
// (/, /stone/) идут через воркер и получают те же заголовки там.
// HSTS — только для этого хоста, без includeSubDomains: зона общая.
writeFileSync(
  join(out, "_headers"),
  [
    "/*",
    "  Strict-Transport-Security: max-age=31536000",
    "  X-Content-Type-Options: nosniff",
    "  Referrer-Policy: strict-origin-when-cross-origin",
    "  X-Robots-Tag: noindex, nofollow",
    "  Content-Security-Policy: frame-ancestors 'self'",
    "  X-Frame-Options: SAMEORIGIN",
    "",
    // фото меняются редко и целиком — сутки свежие, неделю можно отдать
    // старое, пока в фоне тянется новое
    "/stone/img/*",
    "  Cache-Control: public, max-age=86400, stale-while-revalidate=604800",
    "",
    // в имени шрифта уже стоит версия (unbounded-latin-15) — можно надолго
    "/fonts/*",
    "  Cache-Control: public, max-age=2592000, immutable",
    "",
    // меню открывается с корня (QR → /?t=N): воркеру нужна область «/», иначе
    // вход по QR не работает без сети (shell.js регистрирует его с scope "/")
    "/stone/sw.js",
    "  Service-Worker-Allowed: /",
    "  Cache-Control: no-cache",
    "",
  ].join("\n"),
);

// Версия сервис-воркера — хеш файлов сборки: каждая выкатка меняет sw.js, браузер
// ставит новый воркер, он заново кладёт ядро в кэш и чистит кэши прошлой версии.
{
  const h = createHash("sha256");
  for (const f of readdirSync(stoneDir, { recursive: true }).map(String).sort()) {
    const p = join(stoneDir, f);
    if (f === "sw.js" || statSync(p).isDirectory()) continue;
    h.update(f).update(readFileSync(p));
  }
  const swPath = join(stoneDir, "sw.js");
  const sw = readFileSync(swPath, "utf8");
  const next = sw.replace(/const V = "stone-sw-[^"]*";/, `const V = "stone-sw-${h.digest("hex").slice(0, 10)}";`);
  if (next === sw) throw new Error("sw.js: не нашли строку const V = \"stone-sw-…\"");
  writeFileSync(swPath, next);
}

const count = readdirSync(out, { recursive: true }).length;
console.log(
  `stone-site: ${count} файлов из ${ref ? `коммита ${ref}` : "рабочей копии"}` +
    (outside.length ? `, из public/: ${outside.join(", ")}` : "") +
    ` → ${out}`,
);
