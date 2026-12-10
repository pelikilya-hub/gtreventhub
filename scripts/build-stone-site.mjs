// Собирает статику Stone Shop для воркера stone-shop (infra/stone-shop).
//
//   node scripts/build-stone-site.mjs          — из рабочей копии
//   node scripts/build-stone-site.mjs <ref>    — из коммита (git archive),
//                                                когда рабочая копия грязная
//
// Результат — .output/stone-site/stone/…: те же пути /stone/…, что на
// gtrevent.com, поэтому меню работает без правок. Плюс _headers для статики.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const out = join(root, ".output/stone-site");
const ref = process.argv[2];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

if (ref) {
  const tar = execFileSync("git", ["archive", "--format=tar", ref, "public/stone"], { cwd: root, maxBuffer: 256 << 20 });
  execFileSync("tar", ["-x", "-C", out, "--strip-components=1"], { input: tar });
} else {
  cpSync(join(root, "public/stone"), join(out, "stone"), { recursive: true });
}

const index = join(out, "stone/index.html");
if (!existsSync(index)) throw new Error(`нет ${index}`);

// Заголовки для файлов: Cloudflare отдаёт их до воркера, поэтому
// безопасность и noindex задаются здесь, а не в коде.
writeFileSync(
  join(out, "_headers"),
  [
    "/*",
    "  X-Content-Type-Options: nosniff",
    "  Referrer-Policy: strict-origin-when-cross-origin",
    "  X-Robots-Tag: noindex, nofollow",
    "",
  ].join("\n"),
);

const files = readdirSync(join(out, "stone"), { recursive: true }).length;
console.log(`stone-site: ${files} файлов из ${ref ? `коммита ${ref}` : "рабочей копии"} → ${out}`);
