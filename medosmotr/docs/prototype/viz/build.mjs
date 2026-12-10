// Собирает страницу с моделью в двух видах:
//   ../out/viz      — всё в одном app.js, открывается с диска без сети; с неё снимаются картинки;
//   ../out/viz-web  — index.html и main.js как есть, three.js берётся с jsDelivr; для публикации.
import { build } from 'esbuild';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', 'out');
const { version } = JSON.parse(await readFile(join(here, 'node_modules', 'three', 'package.json'), 'utf8'));
const cdn = `https://cdn.jsdelivr.net/npm/three@${version}`;
const page = await readFile(join(here, 'index.html'), 'utf8');
const slot = '<!--SCRIPT-->';
if (!page.includes(slot)) throw new Error('в index.html нет метки для скрипта');

await mkdir(join(out, 'viz'), { recursive: true });
await build({
  entryPoints: [join(here, 'src', 'main.js')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2020',
  legalComments: 'none',
  outfile: join(out, 'viz', 'app.js'),
});
await writeFile(join(out, 'viz', 'index.html'), page.replace(slot, '<script src="app.js"></script>'));

const importmap = JSON.stringify({
  imports: { three: `${cdn}/build/three.module.js`, 'three/examples/jsm/': `${cdn}/examples/jsm/` },
});
await mkdir(join(out, 'viz-web'), { recursive: true });
await writeFile(
  join(out, 'viz-web', 'index.html'),
  page.replace(slot, `<script type="importmap">${importmap}</script>\n<script type="module" src="main.js"></script>`),
);
await copyFile(join(here, 'src', 'main.js'), join(out, 'viz-web', 'main.js'));
console.log(`страница: ${join(out, 'viz', 'index.html')}`);
console.log(`для публикации: ${join(out, 'viz-web')}`);
