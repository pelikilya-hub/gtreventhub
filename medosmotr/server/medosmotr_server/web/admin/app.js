// Кабинет администратора: сводка за сегодня, журнал осмотров, сотрудники, терминалы, пользователи.

import { ApiError, fmt, h, makeApi, num, toast } from "/static/api.js";

const api = makeApi("medosmotr.staff.token");
const root = document.getElementById("app");

const TABS = [
  ["today", "Сегодня"],
  ["journal", "Журнал"],
  ["employees", "Сотрудники"],
  ["devices", "Терминалы"],
  ["staff", "Пользователи"],
  ["orgs", "Организации"],
];

const pad = (value) => String(value).padStart(2, "0");
const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

const state = {
  me: null,
  tab: "today",
  orgs: [],
  journal: { day_from: today(), day_to: today(), org_id: "", decision: "", limit: 100 },
  employeesOrg: "",
  maint: null, // терминал, для которого открыта панель обслуживания
  timer: null, // автообновление сводки
  shown: 0, // номер показа: ответ, пришедший после ухода с вкладки, не должен её перерисовать
};

let main = null;

// ---------------------------------------------------------------- каркас

function topbar(...right) {
  return h("header", { class: "topbar" },
    h("span", { class: "brand" }, "Медосмотр", h("span", { class: "role" }, "администратор")),
    ...right,
  );
}

function mount() {
  const tabs = h("nav", { class: "tabs", role: "tablist" },
    TABS.map(([id, title]) =>
      h("button", { type: "button", role: "tab", "aria-selected": String(id === state.tab), dataset: { tab: id }, onclick: () => show(id) }, title),
    ),
  );
  main = h("main", { class: "page" });
  root.replaceChildren(
    topbar(tabs, h("span", { class: "spacer" }), h("span", { class: "who" }, state.me.full_name), button("Выйти", "ghost small", logout)),
    main,
  );
}

const VIEWS = { today: viewToday, journal: viewJournal, employees: viewEmployees, devices: viewDevices, staff: viewStaff, orgs: viewOrgs };

async function show(tab) {
  state.tab = tab;
  state.shown++;
  clearInterval(state.timer);
  state.timer = null;
  for (const item of root.querySelectorAll(".tabs button")) item.setAttribute("aria-selected", String(item.dataset.tab === tab));
  await run(VIEWS[tab]);
}

// Выполнить действие; ошибки сервера показать человеку.
async function run(fn) {
  try {
    return await fn();
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) {
      api.setToken(null);
      showLogin();
      toast("Сессия закончилась, войдите заново", "bad");
    } else {
      toast(error.message, "bad");
    }
    return undefined;
  }
}

function button(label, cls, fn, props = {}) {
  const node = h("button", { class: `btn ${cls}`, type: "button", ...props }, label);
  node.addEventListener("click", async () => {
    if (node.disabled) return;
    node.disabled = true;
    try {
      await run(fn);
    } finally {
      node.disabled = false;
    }
  });
  return node;
}

function field(label, control, cls = "") {
  return h("label", { class: `field ${cls}` }, h("span", null, label), control);
}

function orgSelect(value, withAll) {
  return h("select", null,
    withAll && h("option", { value: "" }, "Все организации"),
    state.orgs.map((org) => h("option", { value: String(org.id), selected: String(org.id) === String(value) }, org.name)),
  );
}

function tableCard(columns, rows, emptyText) {
  if (!rows.length) return h("div", { class: "card empty" }, emptyText);
  return h("div", { class: "card table-card" },
    h("table", null, h("thead", null, h("tr", null, columns.map((title) => h("th", null, title)))), h("tbody", null, rows)),
  );
}

// Форма, которая отправляет собранные значения и очищается при успехе.
function form(fields, submitLabel, onSubmit) {
  const node = h("form", { class: "card" }, h("div", { class: "form-grid" }, fields, h("div", null, h("button", { class: "btn primary", type: "submit" }, submitLabel))));
  node.addEventListener("submit", async (event) => {
    event.preventDefault();
    const ok = await run(async () => {
      await onSubmit();
      return true;
    });
    if (ok) node.reset();
  });
  return node;
}

// ---------------------------------------------------------------- вход

function showLogin() {
  clearInterval(state.timer);
  state.shown++;
  state.me = null;
  const login = h("input", { type: "text", autocomplete: "username", required: true });
  const password = h("input", { type: "password", autocomplete: "current-password", required: true });
  const node = h("form", { class: "card stack login" },
    h("h1", null, "Вход"),
    h("p", { class: "muted" }, "Кабинет администратора"),
    field("Логин", login),
    field("Пароль", password),
    h("button", { class: "btn primary block", type: "submit" }, "Войти"),
  );
  node.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const reply = await api("/api/staff/login", { method: "POST", body: { login: login.value.trim(), password: password.value } });
      api.setToken(reply.token);
      await start();
    } catch (error) {
      toast(error.message, "bad");
      password.select();
    }
  });
  root.replaceChildren(topbar(), h("main", { class: "page" }, node));
  login.focus();
}

async function logout() {
  try {
    await api("/api/staff/logout", { method: "POST" });
  } catch (error) {
    // Сессия могла уже истечь.
  }
  api.setToken(null);
  showLogin();
}

async function start() {
  if (!api.token()) return showLogin();
  try {
    state.me = await api("/api/staff/me");
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) api.setToken(null);
    showLogin();
    if (!(error instanceof ApiError) || error.status !== 401) toast(error.message, "bad");
    return;
  }
  if (state.me.role !== "admin") {
    root.replaceChildren(
      topbar(h("span", { class: "spacer" }), button("Выйти", "ghost small", logout)),
      h("main", { class: "page" },
        h("div", { class: "card stack login" },
          h("h2", null, "Это кабинет администратора"),
          h("p", { class: "muted" }, `Вы вошли как медработник (${state.me.full_name}).`),
          h("a", { class: "btn primary block", href: "/medic/" }, "Открыть рабочее место медработника"),
        ),
      ),
    );
    return;
  }
  mount();
  await run(async () => {
    state.orgs = (await api("/api/admin/organizations")).items;
  });
  await show(state.tab);
}

// ---------------------------------------------------------------- сегодня

async function viewToday() {
  const shown = state.shown;
  const tiles = h("div", { class: "tiles" });
  const stamp = h("span", { class: "muted small" });
  main.replaceChildren(h("div", { class: "head" }, h("h1", null, "Сегодня"), stamp), tiles);

  const tile = (label, value, unit, note, cls = "") =>
    h("div", { class: `tile ${cls}` },
      h("div", { class: "label" }, label),
      h("div", { class: "value" }, value, unit && h("small", null, unit)),
      note && h("div", { class: "note" }, note),
    );
  const load = async () => {
    const s = await api("/api/admin/stats");
    if (shown !== state.shown) return;
    const decided = s.admitted + s.not_admitted;
    const share = decided ? `${num((s.not_admitted / decided) * 100, 1)}% от решённых` : "";
    const unfinished = (s.by_state.cancelled || 0) + (s.by_state.expired || 0);
    tiles.replaceChildren(
      tile("Осмотров начато", s.today_total, "", unfinished ? `из них не закончено: ${unfinished}` : "все доведены до конца или идут"),
      tile("Допущено", s.admitted, "", "", "ok"),
      tile("Не допущено", s.not_admitted, "", share, s.not_admitted ? "bad" : ""),
      tile("Ждут медработника", s.waiting, "", "в очереди и на рассмотрении", s.waiting > 10 ? "warn" : ""),
      tile("Ожидание решения", s.decision_wait_median_s === null ? "—" : fmt.duration(s.decision_wait_median_s), "",
        s.decision_wait_p95_s === null ? "решений сегодня ещё не было" : `обычно; в худших случаях до ${fmt.duration(s.decision_wait_p95_s)}`),
      tile("Терминалы на связи", s.devices_online, `из ${s.devices_total}`, "", s.devices_online < s.devices_total ? "warn" : ""),
    );
    stamp.textContent = `Обновлено в ${new Date().toLocaleTimeString("ru-RU")}`;
  };
  await load();
  state.timer = setInterval(() => run(load), 15000);
}

// ---------------------------------------------------------------- журнал

function journalQuery(extra = {}) {
  const f = state.journal;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ day_from: f.day_from, day_to: f.day_to, org_id: f.org_id, decision: f.decision, ...extra })) {
    if (value !== "" && value !== null && value !== undefined) params.set(key, value);
  }
  return params.toString();
}

async function viewJournal() {
  const shown = state.shown;
  const f = state.journal;
  const data = await api(`/api/admin/exams?${journalQuery({ limit: f.limit })}`);
  if (shown !== state.shown) return;

  const change = (key) => (event) => {
    f[key] = event.target.value;
    f.limit = 100;
    run(viewJournal);
  };
  const filters = h("div", { class: "filters" },
    h("label", null, h("span", null, "С"), h("input", { type: "date", value: f.day_from, onchange: change("day_from") })),
    h("label", null, h("span", null, "По"), h("input", { type: "date", value: f.day_to, onchange: change("day_to") })),
    h("label", null, h("span", null, "Организация"), (() => {
      const select = orgSelect(f.org_id, true);
      select.addEventListener("change", change("org_id"));
      return select;
    })()),
    h("label", null, h("span", null, "Итог"),
      h("select", { onchange: change("decision") },
        [["", "Любой"], ["admitted", "Допущен"], ["not_admitted", "Не допущен"]].map(([value, title]) =>
          h("option", { value, selected: value === f.decision }, title)),
      ),
    ),
  );

  const result = (item) => {
    if (item.decision) return h("span", { class: `badge ${item.decision === "admitted" ? "ok" : "bad"}` }, item.decision_title);
    return h("span", { class: "badge" }, item.state_title);
  };
  const signature = { "dev-hmac": "тестовая подпись", "cades-bes": "УКЭП" };
  const rows = data.items.map((item) => {
    const r = item.results;
    const bp = r.blood_pressure;
    return h("tr", null,
      h("td", { class: "nowrap" }, item.created_local),
      h("td", null, item.employee.full_name,
        h("span", { class: "sub" }, [item.org_name, item.employee.personnel_no && `таб. № ${item.employee.personnel_no}`].filter(Boolean).join(" · "))),
      h("td", null, item.kind_title, h("span", { class: "sub" }, item.device_serial)),
      h("td", null, r.alcohol ? num(r.alcohol.mg_per_l, 2) : "—"),
      h("td", { class: "nowrap" }, bp ? `${bp.systolic}/${bp.diastolic}` : "—", bp && h("span", { class: "sub" }, `пульс ${bp.pulse}`)),
      h("td", null, r.temperature ? num(r.temperature.celsius, 1) : "—"),
      h("td", null, result(item), item.reasons.length > 0 && h("span", { class: "sub" }, item.reasons.join("; ")), item.comment && h("span", { class: "sub" }, item.comment)),
      h("td", null, item.medic_name || "—", item.decided_local && h("span", { class: "sub" }, item.decided_local)),
      h("td", { class: "nowrap" }, item.conclusion_no || "—",
        item.signature_format && h("span", { class: "sub" }, signature[item.signature_format] || item.signature_format)),
    );
  });

  main.replaceChildren(
    h("div", { class: "head" },
      h("h1", null, "Журнал осмотров"),
      button("Скачать CSV для Excel", "", downloadCsv, { id: "csv" }),
    ),
    filters,
    tableCard(["Начат", "Работник", "Вид · терминал", "Алкоголь, мг/л", "АД", "t, °C", "Итог", "Медработник", "Заключение"], rows, "За этот период осмотров нет."),
    h("div", { class: "row" },
      h("span", { class: "muted small" }, `Показано ${data.items.length} из ${data.total}`),
      data.items.length < data.total && button("Показать ещё", "small", () => {
        f.limit = Math.min(f.limit + 200, 500);
        return viewJournal();
      }),
      data.total > 500 && data.items.length >= 500 && h("span", { class: "muted small" }, "Весь период целиком — в файле CSV."),
    ),
  );
}

async function downloadCsv() {
  const blob = await api(`/api/admin/exams.csv?${journalQuery()}`);
  const url = URL.createObjectURL(blob);
  const link = h("a", { href: url, download: `zhurnal-osmotrov-${state.journal.day_from}_${state.journal.day_to}.csv` });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// ---------------------------------------------------------------- сотрудники

// Любое фото приводим к JPEG разумного размера прямо в браузере.
async function toJpeg(file, maxSide = 900) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = h("canvas", { width: Math.round(image.naturalWidth * scale), height: Math.round(image.naturalHeight * scale) });
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  } finally {
    URL.revokeObjectURL(url);
  }
}

function fmtSnils(snils) {
  return snils.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1-$2-$3 $4");
}

async function viewEmployees() {
  const shown = state.shown;
  const query = state.employeesOrg ? `?org_id=${state.employeesOrg}` : "";
  const data = await api(`/api/admin/employees${query}`);
  if (shown !== state.shown) return;

  const filter = orgSelect(state.employeesOrg, true);
  filter.addEventListener("change", () => {
    state.employeesOrg = filter.value;
    run(viewEmployees);
  });

  const inputs = {
    org_id: orgSelect(state.employeesOrg || (state.orgs[0] && state.orgs[0].id), false),
    full_name: h("input", { type: "text", required: true, minLength: 3, placeholder: "Фамилия Имя Отчество" }),
    phone: h("input", { type: "tel", required: true, placeholder: "+7 999 123-45-67" }),
    birth_date: h("input", { type: "date" }),
    sex: h("select", null, h("option", { value: "" }, "—"), h("option", { value: "м" }, "мужской"), h("option", { value: "ж" }, "женский")),
    personnel_no: h("input", { type: "text" }),
    position: h("input", { type: "text", placeholder: "Водитель автобуса" }),
    snils: h("input", { type: "text", inputMode: "numeric", placeholder: "123-456-789 00" }),
    license_no: h("input", { type: "text", placeholder: "99 99 123456" }),
  };
  const add = form(
    [
      field("Организация", inputs.org_id),
      field("ФИО", inputs.full_name),
      field("Телефон (на него придёт код входа)", inputs.phone),
      field("Дата рождения", inputs.birth_date),
      field("Пол", inputs.sex),
      field("Табельный номер", inputs.personnel_no),
      field("Должность", inputs.position),
      field("СНИЛС", inputs.snils),
      field("Водительское удостоверение", inputs.license_no),
    ],
    "Добавить сотрудника",
    async () => {
      await api("/api/admin/employees", {
        method: "POST",
        body: {
          org_id: Number(inputs.org_id.value),
          full_name: inputs.full_name.value,
          phone: inputs.phone.value,
          birth_date: inputs.birth_date.value || null,
          sex: inputs.sex.value || null,
          personnel_no: inputs.personnel_no.value.trim() || null,
          position: inputs.position.value.trim() || null,
          snils: inputs.snils.value.trim() || null,
          license_no: inputs.license_no.value.trim() || null,
        },
      });
      toast("Сотрудник добавлен");
      await viewEmployees();
    },
  );

  const rows = data.items.map((person) => {
    const file = h("input", { type: "file", accept: "image/*", hidden: true });
    file.addEventListener("change", () =>
      run(async () => {
        if (!file.files.length) return;
        const jpeg = await toJpeg(file.files[0]);
        await api(`/api/admin/employees/${person.id}/photo`, { method: "PUT", raw: { body: jpeg, type: "image/jpeg" } });
        toast("Фото сохранено");
        await viewEmployees();
      }),
    );
    return h("tr", { class: person.is_active ? "" : "off" },
      h("td", null, person.photo_url ? h("img", { class: "avatar", src: person.photo_url, alt: "" }) : h("div", { class: "avatar none" }, "нет")),
      h("td", null, person.full_name, h("span", { class: "sub" }, [person.position, person.birth_date && new Date(person.birth_date).toLocaleDateString("ru-RU")].filter(Boolean).join(" · "))),
      h("td", { class: "nowrap" }, person.phone),
      h("td", null, person.personnel_no || "—",
        (person.snils || person.license_no) && h("span", { class: "sub" }, [person.snils && `СНИЛС ${fmtSnils(person.snils)}`, person.license_no && `ВУ ${person.license_no}`].filter(Boolean).join(" · "))),
      h("td", null, person.org_name),
      h("td", null, person.consent_given ? h("span", { class: "badge ok" }, "Есть") : h("span", { class: "badge" }, "Ещё не давал")),
      h("td", { class: "nowrap" },
        file,
        h("button", { class: "btn small", type: "button", onclick: () => file.click() }, person.photo_url ? "Заменить фото" : "Загрузить фото"),
        " ",
        button(person.is_active ? "Отключить" : "Включить", "small ghost", async () => {
          await api(`/api/admin/employees/${person.id}`, { method: "PATCH", body: { is_active: !person.is_active } });
          await viewEmployees();
        }),
      ),
    );
  });

  main.replaceChildren(
    h("div", { class: "head" }, h("h1", null, "Сотрудники"), filter),
    h("p", { class: "muted" }, "Пройти осмотр может только тот, кто есть в этом списке: вход в приложение — по номеру телефона из карточки. Фото нужно медработнику, чтобы сверить личность."),
    state.orgs.length ? add : h("div", { class: "notice warn" }, "Сначала добавьте организацию на вкладке «Организации»."),
    tableCard(["Фото", "ФИО", "Телефон", "Таб. №", "Организация", "Согласие", ""], rows, "Сотрудников пока нет."),
  );
}

// ---------------------------------------------------------------- терминалы

const INSTRUMENT_TITLES = { alcohol: "Алкотестер", blood_pressure: "Тонометр", temperature: "Термометр", camera: "Камера", environment: "Датчики помещения" };

// Условия, в которых работает терминал: воздух, свет, корпус, часы.
function conditionsText(c) {
  const num = (value, digits = 0) => Number(value).toFixed(digits).replace(".", ",");
  return [
    c.ambient_c != null && `${num(c.ambient_c, 1)} °C`,
    c.humidity_pct != null && `влажность ${num(c.humidity_pct)} %`,
    c.lux != null && `свет ${num(c.lux)} лк`,
    c.case_closed === true && "корпус закрыт",
    c.case_closed === false && "КОРПУС ВСКРЫТ",
    c.clock_synced === false && "часы не сверены по сети",
  ].filter(Boolean).join(", ");
}

// Самочувствие самого терминала: сколько работает программа, место на диске, очередь отправки.
function uptimeText(seconds) {
  if (seconds < 3600) return fmt.duration(seconds);
  const hours = Math.floor(seconds / 3600);
  return hours < 48 ? `${hours} ч ${Math.floor((seconds % 3600) / 60)} мин` : `${Math.floor(hours / 24)} сут`;
}

function healthText(health) {
  const size = (mb) => (mb >= 1024 ? `${num(mb / 1024, 1)} ГБ` : `${mb} МБ`);
  return [
    health.uptime_s != null && `работает ${uptimeText(health.uptime_s)}`,
    health.disk_free_mb != null && `свободно ${size(health.disk_free_mb)}`,
    health.spool_files ? `не отправлено файлов: ${health.spool_files}` : "",
    health.cpu_temp_c != null && `процессор ${num(health.cpu_temp_c, 0)} °C`,
  ].filter(Boolean).join(", ");
}

const TASK_STATES = { queued: "ждёт терминала", done: "выполнено", failed: "не выполнено", expired: "терминал не ответил" };
const TASK_BADGES = { queued: "warn", done: "ok", failed: "bad", expired: "bad" };
const ACTION_HINTS = {
  diagnostics: "Терминал пришлёт сведения о себе: диск, память, приборы, очередь отправки и последние строки журнала.",
  restart_agent: "Программа терминала завершится и запустится заново — несколько секунд. Идущий осмотр прервётся.",
  restart_screen: "Перезапуск браузера на экране терминала.",
  reboot: "Полная перезагрузка компьютера терминала — около минуты. Идущий осмотр прервётся.",
  remote_on: "Терминал сам подключится к узлу поддержки, специалист сможет зайти на него. Закроется через два часа.",
  remote_off: "Закрыть удалённый доступ сейчас.",
};
// Что сейчас на экране терминала — словами.
const SCREEN_MODES = {
  starting: "программа запускается",
  idle: "QR-код, терминал ждёт человека",
  exam: "идёт осмотр",
  blocked: "осмотры остановлены, на экране причина",
  offline: "нет связи с сервером",
};
// Эти действия обрывают осмотр, если он идёт; сервер откажет, пока это не подтверждено.
const DISRUPTIVE = { restart_agent: "перезапустить программу", reboot: "перезагрузить терминал" };

function reportCard(report) {
  const system = report.system || {};
  const agent = report.agent || {};
  const spool = report.spool || {};
  const network = report.network || {};
  const size = (mb) => (mb == null ? "—" : mb >= 1024 ? `${num(mb / 1024, 1)} ГБ` : `${mb} МБ`);
  const facts = [
    ["Программа", `версия ${agent.version || "—"}, работает ${agent.uptime_s == null ? "—" : uptimeText(agent.uptime_s)}`],
    ["Компьютер", `${system.machine || "—"}, ядро ${system.kernel || "—"}, включён ${system.boot_s == null ? "—" : uptimeText(system.boot_s)}`],
    ["Диск", `свободно ${size(system.disk_free_mb)} из ${size(system.disk_total_mb)}`],
    ["Память", `свободно ${size(system.mem_free_mb)} из ${size(system.mem_total_mb)}`],
    ["Нагрузка", `${(system.load || []).map((value) => num(value, 2)).join(" / ") || "—"}${system.cpu_temp_c == null ? "" : `, процессор ${num(system.cpu_temp_c, 0)} °C`}`],
    ["Очередь отправки", spool.files ? `${spool.files} файлов, ${size(spool.mb)}, самый старый ждёт ${uptimeText(spool.oldest_s || 0)}` : "пусто"],
    ["Связь", `адрес терминала ${network.local_address || "—"}, неудачных выходов на связь подряд: ${network.heartbeat_failures ?? "—"}`],
    ["Экран", SCREEN_MODES[agent.screen] || agent.screen || "—"],
    ["Удалённый доступ", report.remote_access === true ? "открыт" : report.remote_access === false ? "закрыт" : "не настроен"],
  ];
  return h("div", { class: "report" },
    h("dl", null, facts.map(([title, text]) => [h("dt", null, title), h("dd", null, text)])),
    h("details", null,
      h("summary", null, `Журнал программы: последние строки (${(report.log || []).length})`),
      h("pre", null, (report.log || []).join("\n") || "пусто"),
    ),
  );
}

async function maintenanceCard(device) {
  const data = await api(`/api/admin/devices/${device.id}/maintenance`);
  const ask = async (action) => {
    try {
      await api(`/api/admin/devices/${device.id}/maintenance`, { method: "POST", body: { action } });
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== "device_busy") throw error;
      if (!confirm(`На терминале идёт осмотр — он будет прерван, человеку придётся начать заново. Всё равно ${DISRUPTIVE[action]}?`)) return;
      await api(`/api/admin/devices/${device.id}/maintenance`, { method: "POST", body: { action, force: true } });
    }
    await viewDevices();
  };
  const actions = data.actions.map((action) =>
    h("div", { class: "maint-action" },
      button(action.title, "small", () => ask(action.code), { dataset: { action: action.code } }),
      h("span", { class: "muted small" }, ACTION_HINTS[action.code] || ""),
    ));
  const history = data.items.map((task) =>
    h("tr", { dataset: { task: task.action, state: task.state } },
      h("td", { class: "nowrap" }, fmt.dateTime(task.created_at), h("span", { class: "sub" }, task.requested_by)),
      h("td", null, task.title),
      h("td", null,
        h("span", { class: `badge ${TASK_BADGES[task.state] || ""}` }, TASK_STATES[task.state] || task.state),
        task.detail && h("span", { class: "sub" }, task.detail),
        task.report && reportCard(task.report),
      ),
    ));
  return {
    waiting: data.items.some((task) => task.state === "queued"),
    node: h("div", { class: "card stack", id: "maintenance" },
      h("div", { class: "head" },
        h("h2", null, `Обслуживание терминала ${device.serial}`),
        button("Закрыть", "small ghost", async () => {
          state.maint = null;
          await viewDevices();
        }),
      ),
      !device.online && h("div", { class: "notice warn" }, "Терминал не на связи. Просьба дождётся его 15 минут; если он не появится, она будет снята."),
      h("p", { class: "muted small" }, "Терминал выполняет только действия из этого списка. Кто и когда о чём просил, сохраняется в журнале действий."),
      h("div", { class: "maint-actions" }, actions),
      history.length ? h("div", { class: "table-card" }, h("table", null, h("thead", null, h("tr", null, ["Когда и кто", "Что", "Чем кончилось"].map((title) => h("th", null, title)))), h("tbody", null, history))) : h("p", { class: "muted" }, "К этому терминалу ещё не обращались."),
    ),
  };
}

async function viewDevices(created) {
  const shown = state.shown;
  clearInterval(state.timer);
  state.timer = null;
  const data = await api("/api/admin/devices");
  if (shown !== state.shown) return;
  const serviced = data.items.find((device) => device.id === state.maint);
  const maintenance = serviced ? await maintenanceCard(serviced) : null;
  if (shown !== state.shown) return;

  const inputs = {
    serial: h("input", { type: "text", required: true, pattern: "[A-Za-z0-9_.\\-]+", placeholder: "T-0002" }),
    org_id: orgSelect(state.orgs[0] && state.orgs[0].id, false),
    location: h("input", { type: "text", placeholder: "КПП, пост № 1" }),
  };
  const add = form(
    [field("Номер терминала", inputs.serial), field("Организация", inputs.org_id), field("Где стоит", inputs.location)],
    "Добавить терминал",
    async () => {
      const device = await api("/api/admin/devices", {
        method: "POST",
        body: { serial: inputs.serial.value.trim(), org_id: Number(inputs.org_id.value), location: inputs.location.value.trim() },
      });
      await viewDevices(device);
    },
  );

  const rows = data.items.map((device) => {
    const seen = device.last_seen_at ? `был на связи ${fmt.dateTime(device.last_seen_at)}` : "ещё ни разу не выходил на связь";
    return h("tr", { class: device.is_active ? "" : "off" },
      h("td", { class: "nowrap" }, h("b", null, device.serial), h("span", { class: "sub" }, [device.model, device.sw_version && `ПО ${device.sw_version}`].filter(Boolean).join(" · "))),
      h("td", null, device.location || "—", h("span", { class: "sub" }, device.org_name)),
      h("td", null,
        h("span", { class: "nowrap" }, h("span", { class: `dot ${device.online ? "on" : ""}` }), device.online ? "На связи" : "Нет связи"),
        !device.online && h("span", { class: "sub" }, seen),
        device.blocked && h("span", { class: "sub" }, h("span", { class: "badge warn" }, device.blocked.message)),
        device.online && conditionsText(device.conditions) && h("span", { class: "sub" }, conditionsText(device.conditions)),
        device.online && healthText(device.health) && h("span", { class: "sub" }, healthText(device.health)),
        device.health.remote_access === true && h("span", { class: "sub" }, h("span", { class: "badge warn" }, "Открыт удалённый доступ")),
      ),
      h("td", null,
        device.instruments.length
          ? device.instruments.map((item) =>
              h("span", { class: "sub", style: item.ok === false ? "color:var(--bad)" : "" },
                `${INSTRUMENT_TITLES[item.kind] || item.kind}: ${item.model || item.driver || "—"}`,
                item.verified_until ? `, поверка до ${new Date(item.verified_until).toLocaleDateString("ru-RU")}` : "",
                item.ok === false ? ` — неисправен${item.detail ? `: ${item.detail}` : ""}` : "",
              ))
          : "—",
      ),
      h("td", { class: "nowrap" },
        button("Обслуживание", "small ghost", async () => {
          state.maint = device.id;
          await viewDevices();
          document.getElementById("maintenance")?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, { dataset: { maint: device.serial } }),
        " ",
        button(device.is_active ? "Отключить" : "Включить", "small ghost", async () => {
          await api(`/api/admin/devices/${device.id}`, { method: "PATCH", body: { is_active: !device.is_active } });
          await viewDevices();
        }),
      ),
    );
  });

  // Необязательные блоки (ключ нового терминала, обслуживание) в список попадают, только если они есть.
  main.replaceChildren(...[
    h("div", { class: "head" }, h("h1", null, "Терминалы")),
    created && created.key && h("div", { class: "card stack", id: "new-key" },
      h("h2", null, `Терминал ${created.serial} добавлен`),
      h("p", null, "Ключ терминала показывается один раз. Впишите его в файл /etc/medosmotr/device.toml на терминале:"),
      h("div", { class: "secret" }, created.key),
    ),
    state.orgs.length ? add : h("div", { class: "notice warn" }, "Сначала добавьте организацию на вкладке «Организации»."),
    tableCard(["Терминал", "Где стоит", "Состояние", "Приборы", ""], rows, "Терминалов пока нет."),
    maintenance && maintenance.node,
  ].filter(Boolean));
  // Пока терминал не ответил на просьбу, страница сама проверяет, не пришёл ли ответ.
  if (maintenance && maintenance.waiting) state.timer = setInterval(() => run(() => viewDevices()), 2000);
}

// ---------------------------------------------------------------- пользователи и организации

async function viewStaff() {
  const shown = state.shown;
  const data = await api("/api/admin/staff");
  if (shown !== state.shown) return;

  const inputs = {
    full_name: h("input", { type: "text", required: true, minLength: 3 }),
    role: h("select", null, h("option", { value: "medic" }, "Медработник"), h("option", { value: "admin" }, "Администратор")),
    login: h("input", { type: "text", required: true, pattern: "[a-z0-9_.\\-]{3,}", autocomplete: "off" }),
    password: h("input", { type: "password", required: true, minLength: 8, autocomplete: "new-password" }),
    cert: h("input", { type: "text", placeholder: "для медработника, 40 знаков" }),
    snils: h("input", { type: "text", inputMode: "numeric", placeholder: "для медработника" }),
  };
  const add = form(
    [
      field("ФИО", inputs.full_name),
      field("Роль", inputs.role),
      field("Логин (латиницей)", inputs.login),
      field("Пароль (не короче 8 знаков)", inputs.password),
      field("Отпечаток сертификата УКЭП", inputs.cert),
      field("СНИЛС", inputs.snils),
    ],
    "Добавить пользователя",
    async () => {
      await api("/api/admin/staff", {
        method: "POST",
        body: {
          full_name: inputs.full_name.value,
          role: inputs.role.value,
          login: inputs.login.value.trim(),
          password: inputs.password.value,
          cert_thumbprint: inputs.cert.value.trim() || null,
          snils: inputs.snils.value.trim() || null,
        },
      });
      toast("Пользователь добавлен");
      await viewStaff();
    },
  );
  const rows = data.items.map((user) =>
    h("tr", { class: user.is_active ? "" : "off" },
      h("td", null, user.full_name),
      h("td", null, user.role === "medic" ? "Медработник" : "Администратор"),
      h("td", null, user.login),
      h("td", null, user.cert_thumbprint || "—"),
    ),
  );
  main.replaceChildren(
    h("div", { class: "head" }, h("h1", null, "Пользователи")),
    h("p", { class: "muted" }, "Медработники выносят заключения, администраторы ведут справочники и журнал. Заключение принимается только с подписью того сертификата, отпечаток которого указан здесь."),
    add,
    tableCard(["ФИО", "Роль", "Логин", "Отпечаток сертификата"], rows, "Пользователей нет."),
  );
}

async function viewOrgs() {
  const shown = state.shown;
  state.orgs = (await api("/api/admin/organizations")).items;
  if (shown !== state.shown) return;

  const inputs = { name: h("input", { type: "text", required: true }), inn: h("input", { type: "text", inputMode: "numeric", pattern: "[0-9]{10}|[0-9]{12}", placeholder: "10 или 12 цифр" }) };
  const add = form([field("Название", inputs.name), field("ИНН", inputs.inn)], "Добавить организацию", async () => {
    await api("/api/admin/organizations", { method: "POST", body: { name: inputs.name.value, inn: inputs.inn.value.trim() || null } });
    toast("Организация добавлена");
    await viewOrgs();
  });
  main.replaceChildren(
    h("div", { class: "head" }, h("h1", null, "Организации")),
    h("p", { class: "muted" }, "Работодатели, чьи сотрудники проходят осмотры. Терминал принимает только сотрудников своей организации."),
    add,
    tableCard(["Название", "ИНН"], state.orgs.map((org) => h("tr", null, h("td", null, org.name), h("td", null, org.inn || "—"))), "Организаций пока нет."),
  );
}

start();
