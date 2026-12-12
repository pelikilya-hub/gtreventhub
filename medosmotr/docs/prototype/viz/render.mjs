// Снимает виды модели в картинки: renders/<вид>.jpg, 1800×1200.
// Запуск: npm run render (сначала собирает страницу).
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = dirname(fileURLToPath(import.meta.url));
const page_url = pathToFileURL(join(here, '..', 'out', 'viz', 'index.html')).href;
const out = join(here, 'renders');
const only = process.argv.slice(2);

await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 900, height: 600 }, deviceScaleFactor: 2, colorScheme: 'light' });
// шрифты из сети не нужны: надписи рисуются запасным шрифтом
await page.route('**/*', (route) => (route.request().url().startsWith('file:') ? route.continue() : route.abort()));
page.on('pageerror', (e) => console.error('ошибка страницы:', e.message));
await page.goto(page_url);
await page.waitForFunction(() => window.viz);
const views = await page.evaluate(() => window.viz.views);
for (const name of views) {
  if (only.length && !only.includes(name)) continue;
  await page.evaluate((v) => window.viz.shot(v), name);
  await page.screenshot({ path: join(out, `${name}.jpg`), type: 'jpeg', quality: 86 });
  console.log(`снято: renders/${name}.jpg`);
}
await browser.close();
