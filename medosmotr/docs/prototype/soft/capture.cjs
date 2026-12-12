// Съёмка экранов программы «по шагам» для альбома и страницы «Как работает программа».
//
// Запускается стендом сквозной проверки (tests/e2e/run.py --flow …) и идёт по настоящей
// программе: сервер, три терминала с эмуляторами приборов, четыре осмотра. На каждом шаге
// снимаются сразу все участники — телефон водителя, экран терминала, рабочее место медработника.
// Данные только демонстрационные. Сам порядок действий повторяет tests/e2e/flow.cjs.
//
// Вместо камеры терминалы стенда показывают ролики из people/ (см. shoot.py): человек садится,
// дует в мундштук, сидит с манжетой, подносит лоб к датчику. Ролик идёт по часам, поэтому и
// сценарий начинает измерения по часам — тогда кадр с камеры совпадает с тем, что измеряется.

const fs = require("node:fs");
const path = require("node:path");
const { chromium, devices } = require("playwright");

const SERVER = process.env.MEDOSMOTR_URL;
const KIOSK_NORMAL = process.env.KIOSK_NORMAL;
const KIOSK_ALCOHOL = process.env.KIOSK_ALCOHOL;
const KIOSK_REST = process.env.KIOSK_REST;
const REF_PHOTO = process.env.REF_PHOTO;
const PHOTOS = process.env.SOFT_PHOTOS; // папка с фото для карточек: ivanov-id.jpg и т. д.
const OUT = process.env.OUT_DIR;

const LONG = 90_000;
// Когда (в секундах от начала осмотра) начинать измерения — под расписание ролика в shoot.py.
const START_AT = { "Алкотест": 5.5, "Давление и пульс": 12.5, "Температура": 22.5 };
const shots = [];

async function shot(page, name) {
  // Сообщения на экране терминала появляются плавно — даём им доехать до места.
  if (name.includes("-kiosk-")) await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  shots.push(name);
  console.log(`  снимок: ${name}.png`);
}

const idle = (kiosk) =>
  kiosk.waitForFunction(() => document.body.dataset.mode === "idle" && document.body.dataset.pairingUrl, null, { timeout: LONG });

async function staffLogin(page, url, login, password) {
  await page.goto(url);
  await page.getByLabel("Логин").fill(login);
  await page.getByLabel("Пароль").fill(password);
  await page.getByRole("button", { name: "Войти" }).click();
}

// Вход водителя по QR: от адреса из кода до экрана «Начнём осмотр». tag — префикс имён снимков (или null).
async function signIn(phoneContext, kiosk, phoneNumber, tag) {
  await idle(kiosk);
  const pairingUrl = await kiosk.evaluate(() => document.body.dataset.pairingUrl);
  const phone = await phoneContext.newPage();
  await phone.goto(pairingUrl);
  await phone.getByLabel("Номер телефона").fill(phoneNumber);
  if (tag) await shot(phone, `${tag}02-phone-login`);
  await phone.getByRole("button", { name: "Получить код" }).click();
  await phone.getByRole("heading", { name: "Код из SMS" }).waitFor();
  if (tag) await shot(phone, `${tag}03-phone-code`);
  await phone.getByRole("button", { name: "Войти" }).click();
  const consent = phone.getByRole("button", { name: "Согласен" });
  const asked = await consent.waitFor({ state: "visible", timeout: 10_000 }).then(() => true, () => false);
  if (asked) {
    if (tag) await shot(phone, `${tag}04-phone-consent`);
    await consent.click();
  }
  await phone.getByRole("heading", { name: "Начнём осмотр" }).waitFor({ timeout: LONG });
  return phone;
}

// Нажать «Начать осмотр» и запомнить время: от него отсчитывается расписание измерений.
async function beginExam(phone, button = "Начать осмотр") {
  await phone.getByRole("button", { name: button }).click();
  return Date.now();
}

const until = (page, t0, seconds) => page.waitForTimeout(Math.max(0, t0 + seconds * 1000 - Date.now()));

// Одно измерение: в свой момент нажать кнопку и дождаться хода. Возвращается, когда идёт прибор.
async function startStep(phone, t0, title, button = "Начать измерение") {
  await phone.getByRole("button", { name: button }).waitFor({ timeout: LONG });
  await until(phone, t0, START_AT[title]);
  await phone.getByRole("button", { name: button }).click();
  await phone.locator(".step.running .bar").waitFor({ timeout: LONG });
  await phone.waitForTimeout(900);
}

// Все три измерения подряд без снимков.
async function measureAll(phone, t0) {
  for (const title of ["Алкотест", "Давление и пульс", "Температура"]) {
    await startStep(phone, t0, title);
    if (title !== "Температура") await phone.locator(".step.done", { hasText: title }).waitFor({ timeout: LONG });
  }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  // --lang: поля дат в кабинете администратора показываются по-русски (ДД.ММ.ГГГГ).
  const browser = await chromium.launch({ args: ["--lang=ru-RU"] });
  const ru = { locale: "ru-RU", timezoneId: "Europe/Moscow" };
  const kioskContext = await browser.newContext({ viewport: { width: 1024, height: 600 }, deviceScaleFactor: 2, ...ru });
  const desk = { viewport: { width: 1440, height: 960 }, deviceScaleFactor: 2, ...ru };
  const medicContext = await browser.newContext(desk);
  const adminContext = await browser.newContext(desk);
  // Экран телефона берём повыше, чем видимая часть в Safari: так заключение помещается целиком.
  const phoneOf = () =>
    browser.newContext({ ...devices["iPhone 13"], viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, ...ru });
  const [phoneA, phoneB, phoneC, phoneD] = [await phoneOf(), await phoneOf(), await phoneOf(), await phoneOf()];

  // --- администратор заводит фото работников: медработнику будет с чем сверять лицо
  console.log("администратор готовит справочники");
  const admin = await adminContext.newPage();
  await staffLogin(admin, `${SERVER}/admin/`, "admin", "admin12345");
  await admin.getByRole("tab", { name: "Сотрудники" }).click();
  const cards = [["Иванов Иван Иванович", "ivanov"], ["Петров Пётр Сергеевич", "petrov"], ["Смирнова Анна Олеговна", "smirnova"]];
  for (const [name, file] of cards) {
    const photo = PHOTOS ? path.join(PHOTOS, `${file}-id.jpg`) : REF_PHOTO;
    await admin.locator("tr", { hasText: name }).locator('input[type="file"]').setInputFiles(photo);
    await admin.locator("tr", { hasText: name }).locator("img.avatar").waitFor();
  }

  const kiosk = await kioskContext.newPage();
  await kiosk.goto(KIOSK_NORMAL);
  await idle(kiosk);
  await kiosk.locator("#qr svg").waitFor();
  const medic = await medicContext.newPage();
  await staffLogin(medic, `${SERVER}/medic/`, "medic", "medic12345");
  await medic.getByRole("heading", { name: "Очередь пуста" }).waitFor();
  await shot(kiosk, "a01-kiosk-qr");
  await shot(medic, "a01-medic-empty");

  // ------------------------------------------------------------ осмотр А: всё в норме
  console.log("осмотр А: показатели в норме");
  const phone1 = await signIn(phoneA, kiosk, "+7 999 000-00-01", "a");
  await shot(phone1, "a05-phone-start");
  const t1 = await beginExam(phone1);
  await kiosk.waitForFunction(() => document.body.dataset.mode === "exam", null, { timeout: LONG });
  await phone1.getByRole("heading", { name: "Есть ли жалобы на самочувствие?" }).waitFor();
  await shot(phone1, "a06-phone-complaints");
  await shot(kiosk, "a06-kiosk-exam");
  await phone1.getByRole("button", { name: "Жалоб нет" }).click();

  const steps = [["Алкотест", "a07", "alcohol"], ["Давление и пульс", "a08", "bp"], ["Температура", "a09", "temp"]];
  for (const [title, tag, short] of steps) {
    await startStep(phone1, t1, title);
    await shot(phone1, `${tag}-phone-${short}`);
    await shot(kiosk, `${tag}-kiosk-${short}`);
    if (title !== "Температура") await phone1.locator(".step.done", { hasText: title }).waitFor({ timeout: LONG });
  }
  await phone1.getByRole("heading", { name: "Данные у медработника" }).waitFor({ timeout: LONG });
  await medic.locator(".idle .count", { hasText: /^1$/ }).waitFor({ timeout: LONG });
  await idle(kiosk);
  await shot(phone1, "a10-phone-waiting");
  await shot(kiosk, "a10-kiosk-free");
  await shot(medic, "a10-medic-queue");

  await medic.locator("#claim").click();
  await medic.getByRole("heading", { name: "Иванов Иван Иванович" }).waitFor();
  await medic.waitForFunction(() => {
    const video = document.querySelector("video");
    return video && video.readyState >= 2 && video.videoWidth > 0 && !video.error;
  }, null, { timeout: LONG });
  await medic.locator("#admit:not([disabled])").waitFor();
  await shot(medic, "a11-medic-card");
  await medic.locator("#admit").click();
  await medic.getByText("Иванов Иван Иванович: допущен").waitFor();
  await kiosk.getByText("Решение медработника").waitFor({ timeout: LONG });
  await phone1.getByText("Допущен", { exact: true }).waitFor({ timeout: LONG });
  await shot(medic, "a12-medic-done");
  await shot(kiosk, "a12-kiosk-result");
  await shot(phone1, "a12-phone-admitted");
  await phone1.getByRole("button", { name: "С заключением ознакомлен" }).click();
  await phone1.getByText("Вы подтвердили ознакомление").waitFor({ timeout: LONG });
  await shot(phone1, "a13-phone-ack");

  // ------------------------------------------------------------ осмотр Б: алкоголь и жалоба
  console.log("осмотр Б: алкоголь в выдохе");
  const kiosk2 = await kioskContext.newPage();
  await kiosk2.goto(KIOSK_ALCOHOL);
  const phone2 = await signIn(phoneB, kiosk2, "+7 999 000-00-02", null);
  const t2 = await beginExam(phone2);
  await phone2.getByRole("button", { name: "Есть жалобы" }).click();
  await phone2.getByPlaceholder("Опишите, что беспокоит").fill("Болит голова");
  await shot(phone2, "b01-phone-complaint");
  await phone2.getByRole("button", { name: "Продолжить" }).click();
  for (const title of ["Алкотест", "Давление и пульс", "Температура"]) {
    await startStep(phone2, t2, title);
    if (title === "Температура") break;
    await phone2.locator(".step.done", { hasText: title }).waitFor({ timeout: LONG });
    if (title === "Алкотест") await shot(phone2, "b02-phone-alcohol");
  }
  await phone2.getByRole("heading", { name: "Данные у медработника" }).waitFor({ timeout: LONG });
  await medic.locator("#claim").click({ timeout: LONG });
  await medic.getByRole("heading", { name: "Петров Пётр Сергеевич" }).waitFor();
  await medic.locator("#refuse:not([disabled])").waitFor();
  await shot(medic, "b03-medic-card");
  await medic.locator("#refuse").click();
  await medic.getByPlaceholder("Комментарий (необязательно)").fill("Направлен на медицинское освидетельствование");
  await shot(medic, "b04-medic-refuse");
  await medic.locator("#refuse-confirm").click();
  await medic.getByText("Петров Пётр Сергеевич: не допущен").waitFor();
  await kiosk2.getByText("Решение медработника").waitFor({ timeout: LONG });
  await phone2.getByText("Не допущен", { exact: true }).waitFor({ timeout: LONG });
  await shot(kiosk2, "b05-kiosk-result");
  await shot(phone2, "b05-phone-refused");

  // ------------------------------------------------------------ осмотр В: давление выше нормы, повтор после отдыха
  console.log("осмотр В: повторное измерение давления");
  const kiosk3 = await kioskContext.newPage();
  await kiosk3.goto(KIOSK_REST);
  const phone3 = await signIn(phoneC, kiosk3, "+7 999 000-00-03", null);
  const t3 = await beginExam(phone3);
  await phone3.getByRole("button", { name: "Жалоб нет" }).click();
  await startStep(phone3, t3, "Алкотест");
  await phone3.locator(".step.done", { hasText: "Алкотест" }).waitFor({ timeout: LONG });
  await startStep(phone3, t3, "Давление и пульс");
  await phone3.locator(".step.repeat", { hasText: "Давление и пульс" }).waitFor({ timeout: LONG });
  await shot(phone3, "c01-phone-repeat");
  await startStep(phone3, t3, "Температура");
  await phone3.getByRole("heading", { name: "Перерыв перед повторным измерением" }).waitFor({ timeout: LONG });
  await idle(kiosk3);
  await shot(phone3, "c02-phone-paused");
  await shot(kiosk3, "c02-kiosk-free");
  await phone3.goto(await kiosk3.evaluate(() => document.body.dataset.pairingUrl));
  const again = phone3.getByRole("button", { name: "Продолжить измерение" });
  await again.waitFor({ timeout: LONG });
  await phone3.getByText("Можно продолжить").waitFor({ timeout: LONG });
  await shot(phone3, "c03-phone-resume");
  // Запись началась заново — и ролик тоже: повторное измерение снова попадает на «манжету».
  const t3b = await beginExam(phone3, "Продолжить измерение");
  const measure = phone3.getByRole("button", { name: "Измерить повторно" });
  await measure.waitFor({ timeout: LONG });
  await phone3.getByText("Можно измерять").waitFor({ timeout: LONG });
  await shot(phone3, "c04-phone-remeasure");
  await until(phone3, t3b, START_AT["Давление и пульс"]);
  await measure.click();
  await phone3.getByRole("heading", { name: "Данные у медработника" }).waitFor({ timeout: LONG });

  await medic.locator("#claim").click({ timeout: LONG });
  await medic.getByRole("heading", { name: "Смирнова Анна Олеговна" }).waitFor();
  await medic.locator("#admit:not([disabled])").waitFor();
  await medic.locator('tr[data-row="blood_pressure"]', { hasText: "измерено 2 раза" }).waitFor();
  await shot(medic, "c05-medic-card");
  await medic.getByRole("button", { name: "Задать индивидуальную норму" }).click();
  const norms = medic.locator(".modal-overlay");
  await norms.getByRole("heading", { name: "Индивидуальная норма давления и пульса" }).waitFor();
  await norms.locator('input[aria-label="Пульс: нижняя граница"]').fill("40");
  await norms.locator('input[aria-label="Пульс: верхняя граница"]').fill("55");
  await shot(medic, "c06-medic-norms");
  await norms.getByRole("button", { name: "Сохранить" }).click();
  await medic.locator('tr[data-row="pulse"].bad').waitFor({ timeout: LONG });
  await medic.locator('tr[data-row="pulse"]').getByText("индивидуальная норма").waitFor();
  await shot(medic, "c07-medic-norms-live");
  await medic.getByRole("button", { name: "Изменить индивидуальную норму" }).click();
  await medic.locator(".modal-overlay").getByRole("button", { name: "Сбросить к общим" }).click();
  await medic.locator('tr[data-row="pulse"]:not(.bad)').waitFor({ timeout: LONG });
  await medic.locator("#admit").click();
  await medic.getByText("Смирнова Анна Олеговна: допущен").waitFor();
  await phone3.getByText("Допущен", { exact: true }).waitFor({ timeout: LONG });

  // ------------------------------------------------------------ осмотр Г: послерейсовый
  console.log("осмотр Г: послерейсовый");
  const phone4 = await signIn(phoneD, kiosk, "+7 999 000-00-01", null);
  await phone4.locator('label:has(input[name="kind"][value="post_trip"])').click();
  await shot(phone4, "d01-phone-start");
  const t4 = await beginExam(phone4);
  await phone4.getByRole("button", { name: "Жалоб нет" }).click();
  await measureAll(phone4, t4);
  await phone4.getByRole("heading", { name: "Данные у медработника" }).waitFor({ timeout: LONG });
  await medic.locator("#claim").click({ timeout: LONG });
  await medic.getByRole("heading", { name: "Иванов Иван Иванович" }).waitFor();
  await medic.locator("#admit:not([disabled])").waitFor();
  await shot(medic, "d02-medic-card");
  await medic.locator("#admit").click();
  await medic.getByText("Иванов Иван Иванович: признаков нет").waitFor();
  await phone4.getByText("Осмотр пройден", { exact: true }).waitFor({ timeout: LONG });
  await shot(phone4, "d03-phone-done");

  // ------------------------------------------------------------ кабинет администратора
  console.log("кабинет администратора");
  const tabs = [["Сегодня", "today"], ["Журнал", "journal"], ["Сотрудники", "employees"], ["Терминалы", "devices"],
    ["Пользователи", "staff"], ["Организации", "orgs"]];
  for (const [tab, name] of tabs) {
    await admin.getByRole("tab", { name: tab }).click();
    if (name === "today") await admin.locator(".tile", { hasText: "Не допущено" }).locator(".value", { hasText: "1" }).waitFor();
    if (name === "journal") await admin.locator("tbody tr").nth(3).waitFor();
    if (name === "devices") await admin.locator("tbody tr", { hasText: "T-0003" }).getByText(/работает/).waitFor();
    await admin.waitForTimeout(500);
    await shot(admin, `e-admin-${name}`);
  }

  // Удалённое обслуживание: администратор просит у терминала отчёт о состоянии (то же — в capture_admin.cjs).
  await admin.getByRole("tab", { name: "Терминалы" }).click();
  await admin.locator('[data-maint="T-0001"]').click();
  await admin.locator('#maintenance [data-action="diagnostics"]').click();
  await admin.locator('#maintenance tr[data-task="diagnostics"][data-state="done"]').waitFor();
  await admin.evaluate(() => document.getElementById("maintenance").scrollIntoView({ block: "start" }));
  await admin.waitForTimeout(500);
  await shot(admin, "e-admin-maintenance");

  await browser.close();
  fs.writeFileSync(path.join(OUT, "shots.json"), JSON.stringify({ shots }, null, 1));
  console.log(`съёмка закончена: ${shots.length} экранов`);
}

main().catch((error) => {
  console.error(String(error && error.stack ? error.stack : error));
  process.exit(1);
});
