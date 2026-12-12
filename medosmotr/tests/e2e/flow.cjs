// Сценарий сквозной проверки. Запускается из run.py, сам ничего не поднимает.
// Проходит три осмотра (в норме, с алкоголем, с повторным измерением давления) глазами всех участников.

const fs = require("node:fs");
const path = require("node:path");
const { chromium, devices } = require("playwright");

const SERVER = process.env.MEDOSMOTR_URL;
const KIOSK_NORMAL = process.env.KIOSK_NORMAL;
const KIOSK_ALCOHOL = process.env.KIOSK_ALCOHOL;
const KIOSK_REST = process.env.KIOSK_REST;
const REF_PHOTO = process.env.REF_PHOTO;
const OUT = process.env.OUT_DIR;

const LONG = 90_000; // измерения идут десятки секунд

function check(condition, message) {
  if (!condition) throw new Error(`Проверка не прошла: ${message}`);
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  console.log(`  снимок: ${name}.png`);
}

async function staffLogin(page, url, login, password) {
  await page.goto(url);
  await page.getByLabel("Логин").fill(login);
  await page.getByLabel("Пароль").fill(password);
  await page.getByRole("button", { name: "Войти" }).click();
}

// Водитель проходит осмотр до передачи данных медработнику. Возвращает страницу телефона.
async function driverExam(phoneContext, kiosk, phoneNumber, tag, { complaint, repeat, kind } = {}) {
  await kiosk.waitForFunction(() => document.body.dataset.mode === "idle" && document.body.dataset.pairingUrl, null, { timeout: LONG });
  const pairingUrl = await kiosk.evaluate(() => document.body.dataset.pairingUrl);
  check(pairingUrl.startsWith(`${SERVER}/m/?t=`), `в QR-коде адрес приложения, а не ${pairingUrl}`);

  const phone = await phoneContext.newPage();
  await phone.goto(pairingUrl);
  check(!phone.url().includes("t="), "одноразовый код убран из адресной строки");

  await phone.getByLabel("Номер телефона").fill(phoneNumber);
  if (tag === "a") await shot(phone, "phone-1-login");
  await phone.getByRole("button", { name: "Получить код" }).click();
  await phone.getByRole("button", { name: "Войти" }).click();

  // Согласие даётся один раз: у вернувшегося работника этого экрана уже нет.
  const consent = phone.getByRole("button", { name: "Согласен" });
  await consent.waitFor({ state: "visible", timeout: 10_000 }).then(() => consent.click()).catch(() => {});
  await phone.getByRole("heading", { name: "Начнём осмотр" }).waitFor({ timeout: LONG });
  // Переключатель вида осмотра: сам radio визуально скрыт, кликаем по его подписи.
  if (kind) await phone.locator(`label:has(input[name="kind"][value="${kind}"])`).click();
  if (tag === "a") await shot(phone, "phone-2-start");
  await phone.getByRole("button", { name: "Начать осмотр" }).click();

  // Терминал включает камеру и показывает, кого осматривает.
  await kiosk.waitForFunction(() => document.body.dataset.mode === "exam", null, { timeout: LONG });

  if (complaint) {
    await phone.getByRole("button", { name: "Есть жалобы" }).click();
    await phone.getByPlaceholder("Опишите, что беспокоит").fill(complaint);
    await phone.getByRole("button", { name: "Продолжить" }).click();
  } else {
    await phone.getByRole("heading", { name: "Есть ли жалобы на самочувствие?" }).waitFor();
    if (tag === "a") await shot(phone, "phone-3-complaints");
    await phone.getByRole("button", { name: "Жалоб нет" }).click();
  }

  for (const title of ["Алкотест", "Давление и пульс", "Температура"]) {
    await phone.getByRole("button", { name: "Начать измерение" }).click();
    if (title === "Давление и пульс") {
      // Ловим середину измерения: и на телефоне, и на экране терминала виден ход.
      await phone.locator(".step.running .bar").waitFor({ timeout: LONG });
      await phone.waitForTimeout(1500);
      await shot(phone, `phone-4-measuring-${tag}`);
      await shot(kiosk, `kiosk-2-measuring-${tag}`);
    }
    if (repeat && title === "Давление и пульс") {
      // Давление вне нормы: к медработнику осмотр не уходит, назначено повторное измерение.
      await phone.locator(".step.repeat", { hasText: title }).waitFor({ timeout: LONG });
      continue;
    }
    if (repeat && title === "Температура") {
      // Последний «обычный» шаг. Как только он измерен, осмотр уходит на паузу, а не остаётся
      // со списком шагов, — поэтому дальше ждём не «готово», а экран перерыва (в repeatViaRelease).
      break;
    }
    // После последнего измерения список шагов сменяется экраном ожидания — его ждём ниже.
    if (title !== "Температура") await phone.locator(".step.done", { hasText: title }).waitFor({ timeout: LONG });
  }
  if (repeat) return repeatViaRelease(phone, kiosk);
  await phone.getByRole("heading", { name: "Данные у медработника" }).waitFor({ timeout: LONG });
  await shot(phone, `phone-5-waiting-${tag}`);
  return phone;
}

// Освобождение терминала: на время перерыва осмотр на паузе, терминал свободен, вернуться — по QR.
async function repeatViaRelease(phone, kiosk) {
  await phone.getByRole("heading", { name: "Перерыв перед повторным измерением" }).waitFor({ timeout: LONG });
  check(await phone.getByText("Терминал сейчас свободен").isVisible(), "на паузе сказано, что терминал свободен");
  check(
    (await phone.getByRole("button", { name: "Продолжить измерение" }).count()) === 0,
    "без нового QR продолжить нельзя — сначала нужно вернуться к терминалу",
  );
  // Терминал снова показывает QR: пока человек отдыхает, им может воспользоваться другой.
  await kiosk.waitForFunction(
    () => document.body.dataset.mode === "idle" && document.body.dataset.pairingUrl, null, { timeout: LONG },
  );
  await shot(phone, "phone-8-paused");
  await shot(kiosk, "kiosk-4-terminal-freed");

  // Человек возвращается к терминалу и снова сканирует QR — приложение узнаёт незаконченный осмотр.
  const pairingUrl = await kiosk.evaluate(() => document.body.dataset.pairingUrl);
  await phone.goto(pairingUrl);
  const again = phone.getByRole("button", { name: "Продолжить измерение" });
  await again.waitFor({ timeout: LONG });
  await phone.getByText("Можно продолжить").waitFor({ timeout: LONG });
  check(await again.isEnabled(), "после перерыва и повторного QR можно продолжить осмотр");
  await shot(phone, "phone-9-resume-ready");
  await again.click();

  // Терминал снова занят этим осмотром — выполняем повторное измерение.
  const measure = phone.getByRole("button", { name: "Измерить повторно" });
  await measure.waitFor({ timeout: LONG });
  await phone.getByText("Можно измерять").waitFor({ timeout: LONG });
  await measure.click();

  await phone.getByRole("heading", { name: "Данные у медработника" }).waitFor({ timeout: LONG });
  await shot(phone, "phone-10-repeat-done");
  return phone;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const failures = [];
  const watch = (page, who) => {
    page.on("pageerror", (error) => failures.push(`${who}: ошибка на странице: ${error.message}`));
    page.on("console", (message) => {
      // 4xx — это ответы сервера, которые интерфейс обрабатывает сам. Прерванный при повторном
      // сканировании QR запрос (навигация обрывает длинный опрос) — тоже не ошибка интерфейса.
      const text = message.text();
      const expected = /status of 4\d\d/.test(text) || /ERR_ABORTED|Failed to fetch|Load failed/i.test(text);
      if (message.type() === "error" && !expected) failures.push(`${who}: ${text}`);
    });
  };

  const kioskContext = await browser.newContext({ viewport: { width: 1024, height: 600 }, deviceScaleFactor: 2 });
  const desk = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: "ru-RU", timezoneId: "Europe/Moscow" };
  const medicContext = await browser.newContext(desk);
  const adminContext = await browser.newContext({ ...desk, acceptDownloads: true });
  const phoneA = await browser.newContext({ ...devices["iPhone 13"], locale: "ru-RU", timezoneId: "Europe/Moscow" });
  const phoneB = await browser.newContext({ ...devices["Pixel 7"], locale: "ru-RU", timezoneId: "Europe/Moscow" });
  const phoneC = await browser.newContext({ ...devices["iPhone 13"], locale: "ru-RU", timezoneId: "Europe/Moscow" });
  // Отдельный телефон для послерейсового осмотра: тот же работник, но свежая сессия (новый вход).
  const phoneD = await browser.newContext({ ...devices["Pixel 7"], locale: "ru-RU", timezoneId: "Europe/Moscow" });
  for (const context of [kioskContext, medicContext, adminContext, phoneA, phoneB, phoneC, phoneD]) context.on("page", (page) => watch(page, page.url() || "страница"));

  // --- администратор: эталонное фото водителя, чтобы медработнику было с чем сверять
  console.log("администратор готовит справочники");
  const admin = await adminContext.newPage();
  await staffLogin(admin, `${SERVER}/admin/`, "admin", "admin12345");
  await admin.getByRole("tab", { name: "Сотрудники" }).click();
  const ivanov = admin.locator("tr", { hasText: "Иванов Иван Иванович" });
  await ivanov.locator('input[type="file"]').setInputFiles(REF_PHOTO);
  await admin.locator("tr", { hasText: "Иванов Иван Иванович" }).locator("img.avatar").waitFor();

  // --- экран терминала
  console.log("терминал показывает QR-код");
  const kiosk = await kioskContext.newPage();
  await kiosk.goto(KIOSK_NORMAL);
  await kiosk.waitForFunction(() => document.body.dataset.mode === "idle" && document.body.dataset.pairingUrl, null, { timeout: LONG });
  await kiosk.locator("#qr svg").waitFor();
  await shot(kiosk, "kiosk-1-qr");

  // --- медработник ждёт
  const medic = await medicContext.newPage();
  await staffLogin(medic, `${SERVER}/medic/`, "medic", "medic12345");
  await medic.getByRole("heading", { name: "Очередь пуста" }).waitFor();

  // --- осмотр 1: всё в норме
  console.log("осмотр 1: показатели в норме");
  const phone1 = await driverExam(phoneA, kiosk, "+7 999 000-00-01", "a");

  await medic.locator(".idle .count", { hasText: /^1$/ }).waitFor({ timeout: LONG });
  await medic.getByRole("heading", { name: "осмотр ждёт" }).waitFor();
  await shot(medic, "medic-1-queue");
  await medic.locator("#claim").click();
  await medic.locator(".exam").waitFor();
  await medic.getByRole("heading", { name: "Иванов Иван Иванович" }).waitFor();
  // Видео действительно загрузилось и играет, а не просто нарисован проигрыватель.
  await medic.waitForFunction(() => {
    const video = document.querySelector("video");
    return video && video.readyState >= 2 && video.videoWidth > 0 && !video.error;
  }, null, { timeout: LONG });
  check((await medic.locator(".photo").count()) >= 2, "в карточке есть эталонное фото и кадр с осмотра");
  check(await medic.locator("#admit").isDisabled(), "первые полторы секунды кнопка решения не нажимается");
  await medic.locator("#admit:not([disabled])").waitFor();
  check((await medic.locator(".notice.ok").count()) === 1, "при нормальных показателях отклонений нет");
  // Терминал сам сообщил, в каких условиях шли измерения.
  const room = await medic.locator('tr[data-row="conditions"]').innerText();
  check(/22,5 °C/.test(room) && /влажность 45 %/.test(room) && /свет 420 лк/.test(room) && /корпус закрыт/.test(room),
    `в карточке видны условия в помещении: ${room}`);
  await shot(medic, "medic-2-card-normal");
  await medic.locator("#admit").click();
  await medic.getByText("Иванов Иван Иванович: допущен").waitFor();
  await medic.getByRole("heading", { name: "Очередь пуста" }).waitFor();

  await phone1.getByText("Допущен", { exact: true }).waitFor({ timeout: LONG });
  await shot(phone1, "phone-6-admitted");
  // Работник подтверждает ознакомление с заключением — его простая электронная подпись.
  await phone1.getByRole("button", { name: "С заключением ознакомлен" }).click();
  await phone1.getByText("Вы подтвердили ознакомление").waitFor({ timeout: LONG });
  await shot(phone1, "phone-6b-acknowledged");
  await kiosk.waitForFunction(() => document.body.dataset.mode === "idle", null, { timeout: LONG });
  await shot(kiosk, "kiosk-3-result");

  // --- осмотр 2: алкоголь и жалоба, второй терминал
  console.log("осмотр 2: алкоголь в выдохе");
  const kiosk2 = await kioskContext.newPage();
  await kiosk2.goto(KIOSK_ALCOHOL);
  const phone2 = await driverExam(phoneB, kiosk2, "+7 999 000-00-02", "b", { complaint: "Болит голова" });

  await medic.locator("#claim").click({ timeout: LONG });
  await medic.getByRole("heading", { name: "Петров Пётр Сергеевич" }).waitFor();
  await medic.locator("#refuse:not([disabled])").waitFor();
  check((await medic.locator(".notice.bad").count()) >= 1, "превышение по алкоголю выделено красным");
  check((await medic.locator('tr[data-row="alcohol"].bad').count()) === 1, "строка алкоголя подсвечена");
  await medic.locator("#refuse").click();
  check(await medic.locator('.reasons input[value="alcohol"]').isChecked(), "причина «алкоголь» отмечена заранее");
  check(await medic.locator('.reasons input[value="complaints"]').isChecked(), "причина «жалобы» отмечена заранее");
  await medic.getByPlaceholder("Комментарий (необязательно)").fill("Направлен на медицинское освидетельствование");
  await shot(medic, "medic-3-card-alcohol");
  await medic.locator("#refuse-confirm").click();
  await medic.getByText("Петров Пётр Сергеевич: не допущен").waitFor();

  await phone2.getByText("Не допущен", { exact: true }).waitFor({ timeout: LONG });
  await shot(phone2, "phone-7-not-admitted");

  // --- осмотр 3: давление выше нормы, после отдыха — в норме
  console.log("осмотр 3: повторное измерение давления");
  const kiosk3 = await kioskContext.newPage();
  await kiosk3.goto(KIOSK_REST);
  const phone3 = await driverExam(phoneC, kiosk3, "+7 999 000-00-03", "c", { repeat: true });

  await medic.locator("#claim").click({ timeout: LONG });
  await medic.getByRole("heading", { name: "Смирнова Анна Олеговна" }).waitFor();
  await medic.locator("#admit:not([disabled])").waitFor();
  await medic.locator('tr[data-row="blood_pressure"]', { hasText: "измерено 2 раза" }).waitFor();
  await medic.getByText("Давление измерялось повторно").waitFor();
  check((await medic.locator('tr[data-row="blood_pressure"].bad').count()) === 0, "итоговое давление в норме — строка не красная");
  await shot(medic, "medic-4-card-repeat");

  // Индивидуальная норма с обновлением карточки в реальном времени: медработник задаёт
  // персональные границы пульса, и открытая карточка пересчитывается сама — без перезагрузки.
  console.log("осмотр 3: индивидуальная норма обновляет открытую карточку вживую");
  check((await medic.locator('tr[data-row="pulse"].bad').count()) === 0, "пульс в общей норме — строка не красная");
  await medic.getByRole("button", { name: "Задать индивидуальную норму" }).click();
  const norms = medic.locator(".modal-overlay");
  await norms.getByRole("heading", { name: "Индивидуальная норма давления и пульса" }).waitFor();
  // Узкие границы пульса, под которые нынешний результат заведомо не попадает.
  await norms.locator('input[aria-label="Пульс: нижняя граница"]').fill("40");
  await norms.locator('input[aria-label="Пульс: верхняя граница"]').fill("55");
  await shot(medic, "medic-5-norms-form");
  await norms.getByRole("button", { name: "Сохранить" }).click();
  // Длинный опрос будит открытую карточку: пульс стал отклонением без перезагрузки страницы.
  await medic.locator('tr[data-row="pulse"].bad').waitFor({ timeout: LONG });
  await medic.locator('tr[data-row="pulse"]').getByText("индивидуальная норма").waitFor();
  const pulseNorm = await medic.locator('tr[data-row="pulse"] td.n').innerText();
  check(pulseNorm.includes("40") && pulseNorm.includes("55"), `в строке пульса видна персональная норма: ${pulseNorm}`);
  await shot(medic, "medic-6-norms-applied");

  // Сброс к общим — тоже вживую: отклонение исчезает, карточка снова чистая.
  await medic.getByRole("button", { name: "Изменить индивидуальную норму" }).click();
  await medic.locator(".modal-overlay").getByRole("button", { name: "Сбросить к общим" }).click();
  await medic.locator('tr[data-row="pulse"]:not(.bad)').waitFor({ timeout: LONG });
  check((await medic.locator('tr[data-row="pulse"] .sub', { hasText: "индивидуальная норма" }).count()) === 0,
    "после сброса персональная норма пульса снята");
  check((await medic.getByRole("button", { name: "Задать индивидуальную норму" }).count()) === 1,
    "кнопка вернулась к исходному виду");

  // Повторное измерение — замечание, а не основание для отказа: допуск без дополнительного подтверждения.
  await medic.locator("#admit").click();
  await medic.getByText("Смирнова Анна Олеговна: допущен").waitFor();
  await phone3.getByText("Допущен", { exact: true }).waitFor({ timeout: LONG });

  // --- осмотр 4: послерейсовый. Выверенные формулировки: не «допуск к работе», а «признаки выявлены/нет».
  console.log("осмотр 4: послерейсовый — выверенные формулировки");
  const phone4 = await driverExam(phoneD, kiosk, "+7 999 000-00-01", "d", { kind: "post_trip" });

  await medic.locator("#claim").click({ timeout: LONG });
  await medic.getByRole("heading", { name: "Иванов Иван Иванович" }).waitFor();
  await medic.locator("#admit:not([disabled])").waitFor();
  // Кнопки медработника выверены под послерейсовый осмотр.
  check((await medic.locator("#admit").innerText()).includes("Признаков нет"), "вместо «Допустить» — «Признаков нет»");
  check((await medic.locator("#refuse").innerText()).includes("Выявлены признаки"), "вместо «Не допустить» — «Выявлены признаки»");
  await shot(medic, "medic-7-card-post-trip");
  await medic.locator("#admit").click();
  await medic.getByText("Иванов Иван Иванович: признаков нет").waitFor();

  // На телефоне водителя — тоже выверенная формулировка, без «Допущен».
  await phone4.getByText("Осмотр пройден", { exact: true }).waitFor({ timeout: LONG });
  await phone4.getByText("Признаков не выявлено", { exact: true }).waitFor();
  check((await phone4.getByText("Допущен", { exact: true }).count()) === 0, "послерейсовый не говорит «Допущен»");
  await shot(phone4, "phone-11-post-trip-done");

  // --- администратор: сводка, журнал, выгрузка, новый терминал
  console.log("администратор смотрит итоги");
  await admin.getByRole("tab", { name: "Сегодня" }).click();
  await admin.locator(".tile", { hasText: "Не допущено" }).locator(".value", { hasText: "1" }).waitFor();
  await shot(admin, "admin-1-today");

  await admin.getByRole("tab", { name: "Журнал" }).click();
  await admin.locator("tbody tr").nth(3).waitFor();
  check((await admin.locator("tbody tr").count()) === 4, "в журнале четыре осмотра");
  await shot(admin, "admin-2-journal");
  const [download] = await Promise.all([admin.waitForEvent("download"), admin.locator("#csv").click()]);
  const csv = fs.readFileSync(await download.path(), "utf8");
  check(csv.charCodeAt(0) === 0xfeff, "CSV начинается с метки UTF-8 — Excel откроет кириллицу");
  check(csv.includes("Иванов Иван Иванович") && csv.includes("Не допущен"), "в CSV есть осмотры и недопуск");
  check(csv.trim().split("\r\n").length === 5, "в CSV заголовок и четыре строки");
  check(csv.includes("прошел предсменный (предрейсовый) медицинский осмотр, к исполнению трудовых обязанностей НЕ допущен"), "запись предрейсового — в формулировке приказа");
  check(csv.includes("прошел послесменный, послерейсовый медицинский осмотр"), "запись послерейсового — в формулировке приказа");

  await admin.getByRole("tab", { name: "Сотрудники" }).click();
  // У Иванова теперь два пройденных осмотра (предрейсовый и послерейсовый) — берём любой «ОК»-бейдж.
  await admin.locator("tr", { hasText: "Иванов Иван Иванович" }).locator(".badge.ok").first().waitFor();
  await shot(admin, "admin-3-employees");

  await admin.getByRole("tab", { name: "Терминалы" }).click();
  await admin.getByLabel("Номер терминала").fill("T-0009");
  await admin.getByLabel("Где стоит").fill("Автопарк, въезд");
  await admin.getByRole("button", { name: "Добавить терминал" }).click();
  await admin.locator("#new-key .secret").waitFor();
  check((await admin.locator("#new-key .secret").innerText()).length >= 32, "ключ нового терминала показан");
  check((await admin.locator("tbody tr").count()) === 4, "в списке четыре терминала");
  const online = await admin.locator("tbody tr", { hasText: "T-0001" }).innerText();
  check(/На связи/.test(online) && /корпус закрыт/.test(online) && /Датчики помещения/.test(online),
    `у терминала на связи видны условия работы: ${online}`);
  await shot(admin, "admin-4-devices");

  // --- медработнику нельзя в кабинет администратора, и наоборот
  const stray = await medicContext.newPage();
  await stray.goto(`${SERVER}/admin/`);
  await stray.getByRole("heading", { name: "Это кабинет администратора" }).waitFor();
  await stray.close();

  await browser.close();
  if (failures.length) throw new Error(`Ошибки в браузере:\n${failures.join("\n")}`);
  console.log("сквозная проверка пройдена");
}

main().catch((error) => {
  console.error(String(error && error.stack ? error.stack : error));
  process.exit(1);
});
