// Съёмка двух экранов администратора: список терминалов и удалённое обслуживание.
//
// Запускается стендом сквозной проверки (tests/e2e/run.py --flow …), см. shoot.py --admin.
// Тот же кусок есть в конце capture.cjs; отдельный сценарий нужен, чтобы переснять эти
// экраны, не проходя заново все осмотры.

const path = require("node:path");
const { chromium } = require("playwright");

const SERVER = process.env.MEDOSMOTR_URL;
const OUT = process.env.OUT_DIR;

async function shot(page, name) {
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  console.log(`  снимок: ${name}.png`);
}

// Открыть обслуживание терминала, попросить отчёт о состоянии и дождаться ответа терминала.
async function maintenance(admin, serial) {
  await admin.getByRole("tab", { name: "Терминалы" }).click();
  await admin.locator("tbody tr", { hasText: serial }).getByText(/работает/).waitFor();
  await admin.locator(`[data-maint="${serial}"]`).click();
  await admin.locator('#maintenance [data-action="diagnostics"]').click();
  await admin.locator('#maintenance tr[data-task="diagnostics"][data-state="done"]').waitFor();
  await admin.locator("#maintenance").scrollIntoViewIfNeeded();
  await admin.evaluate(() => document.getElementById("maintenance").scrollIntoView({ block: "start" }));
  await admin.waitForTimeout(500);
}

async function main() {
  const browser = await chromium.launch({ args: ["--lang=ru-RU"] });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 }, deviceScaleFactor: 2, locale: "ru-RU", timezoneId: "Europe/Moscow",
  });
  const admin = await context.newPage();
  await admin.goto(`${SERVER}/admin/`);
  await admin.getByLabel("Логин").fill("admin");
  await admin.getByLabel("Пароль").fill("admin12345");
  await admin.getByRole("button", { name: "Войти" }).click();

  // Стенд только что поднят; пусть терминалы поработают, прежде чем показывать их состояние.
  await admin.waitForTimeout(45_000);
  await admin.getByRole("tab", { name: "Терминалы" }).click();
  await admin.locator("tbody tr", { hasText: "T-0003" }).getByText(/работает/).waitFor();
  await admin.waitForTimeout(500);
  await shot(admin, "e-admin-devices");

  await maintenance(admin, "T-0001");
  await shot(admin, "e-admin-maintenance");
  await browser.close();
}

main().catch((error) => {
  console.error(String(error && error.stack ? error.stack : error));
  process.exit(1);
});
