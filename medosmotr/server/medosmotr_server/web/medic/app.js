// Рабочее место медработника: очередь осмотров, карточка с записью и показателями, решение.
// Решение принимает и подписывает человек. Система только подсвечивает отклонения.

import { ApiError, fmt, h, makeApi, num, plural, sleep, toast } from "/static/api.js";

const api = makeApi("medosmotr.staff.token");
const root = document.getElementById("app");
const AUTO_KEY = "medosmotr.medic.auto";
// Столько времени после открытия карточки кнопки решения не нажимаются: двойной щелчок
// по «Допустить» не должен попасть в следующий осмотр, который встал на то же место.
const GUARD_MS = 1500;

const state = {
  me: null,
  queue: null,
  exam: null,
  draft: null, // null — выбор решения; {mode: "admit" | "refuse", reasons: Set, comment}
  auto: localStorage.getItem(AUTO_KEY) === "1",
  busy: false,
  session: 0, // растёт при входе и выходе: по нему фоновые циклы понимают, что им пора остановиться
};

const ui = { pill: null, main: null };
let card = null; // узлы открытой карточки осмотра, которые обновляются по отдельности

// ---------------------------------------------------------------- каркас

function topbar(...right) {
  return h("header", { class: "topbar" },
    h("span", { class: "brand" }, "Медосмотр", h("span", { class: "role" }, "медработник")),
    h("span", { class: "spacer" }),
    ...right,
  );
}

function signingBanner() {
  const mode = state.me.signing;
  if (mode === "dev") {
    return h("div", { class: "banner" }, "Режим разработки: заключения подписываются тестовой подписью и не имеют юридической силы.");
  }
  const text = mode === "cades"
    ? "Подпись УКЭП в браузере на этом рабочем месте не подключена — оформить заключение нельзя."
    : "На сервере не настроена проверка электронной подписи — оформить заключение нельзя.";
  return h("div", { class: "banner bad" }, text);
}

function mount() {
  ui.pill = h("span", { class: "queue-pill" });
  ui.main = h("main", { class: "page" });
  root.replaceChildren(
    topbar(ui.pill, h("span", { class: "who" }, state.me.full_name), action("Выйти", "ghost small", logout)),
    signingBanner(),
    ui.main,
  );
}

// Кнопка, которая не срабатывает повторно, пока идёт запрос.
function action(label, cls, fn, props = {}) {
  const button = h("button", { class: `btn ${cls}`, type: "button", ...props }, label);
  button.addEventListener("click", async () => {
    if (state.busy) return;
    state.busy = true;
    try {
      await fn();
    } catch (error) {
      handle(error);
    } finally {
      state.busy = false;
    }
  });
  return button;
}

function handle(error) {
  if (!(error instanceof ApiError)) throw error;
  if (error.status === 401) return expire();
  toast(error.message, "bad");
  if (error.code === "not_yours") closeExam();
}

// ---------------------------------------------------------------- вход

function showLogin() {
  state.session++;
  state.me = null;
  state.exam = null;
  card = null;
  const login = h("input", { type: "text", autocomplete: "username", required: true });
  const password = h("input", { type: "password", autocomplete: "current-password", required: true });
  const form = h("form", { class: "card stack login" },
    h("h1", null, "Вход"),
    h("p", { class: "muted" }, "Рабочее место медработника"),
    h("label", { class: "field" }, h("span", null, "Логин"), login),
    h("label", { class: "field" }, h("span", null, "Пароль"), password),
    h("button", { class: "btn primary block", type: "submit" }, "Войти"),
  );
  form.addEventListener("submit", async (event) => {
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
  root.replaceChildren(topbar(), h("main", { class: "page" }, form));
  login.focus();
}

function expire() {
  api.setToken(null);
  showLogin();
  toast("Сессия закончилась, войдите заново", "bad");
}

async function logout() {
  try {
    if (state.exam) await api(`/api/medic/exams/${state.exam.id}/release`, { method: "POST" });
    await api("/api/staff/logout", { method: "POST" });
  } catch (error) {
    // Выходим в любом случае: незакрытый осмотр сервер вернёт в очередь сам.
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
  if (state.me.role !== "medic") {
    root.replaceChildren(
      topbar(action("Выйти", "ghost small", logout)),
      h("main", { class: "page" },
        h("div", { class: "card stack login" },
          h("h2", null, "Это рабочее место медработника"),
          h("p", { class: "muted" }, `Вы вошли как администратор (${state.me.full_name}).`),
          h("a", { class: "btn primary block", href: "/admin/" }, "Открыть кабинет администратора"),
        ),
      ),
    );
    return;
  }
  mount();
  const session = ++state.session;
  showIdle();
  watchQueue(session);
}

// ---------------------------------------------------------------- очередь

async function watchQueue(session) {
  let sig = "";
  while (session === state.session) {
    try {
      const view = await api(`/api/medic/queue?sig=${encodeURIComponent(sig)}&wait=20`);
      if (session !== state.session) return;
      sig = view.sig;
      state.queue = view;
      await onQueue();
    } catch (error) {
      if (session !== state.session) return;
      if (error instanceof ApiError && error.status === 401) return expire();
      await sleep(3000); // связь моргнула — пробуем снова
    }
  }
}

async function onQueue() {
  renderPill();
  if (state.exam) return; // идёт осмотр: очередь только показываем
  const queue = state.queue;
  if (queue.my_exam_id) {
    // Осмотр уже закреплён за нами (например, страницу перезагрузили) — возвращаемся к нему.
    try {
      return openExam(await api(`/api/medic/exams/${queue.my_exam_id}`));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return expire();
    }
  }
  if (state.auto && queue.waiting > 0) return claim(false);
  showIdle();
}

function renderPill() {
  const waiting = state.queue ? state.queue.waiting : 0;
  ui.pill.className = `queue-pill ${waiting ? "hot" : ""}`;
  ui.pill.replaceChildren("В очереди", h("b", null, waiting));
}

function showIdle() {
  if (state.exam) return;
  const queue = state.queue || { waiting: 0, oldest_wait_s: 0 };
  const auto = h("input", {
    type: "checkbox",
    checked: state.auto,
    onchange: (event) => {
      setAuto(event.target.checked);
      if (state.auto) onQueue();
    },
  });
  ui.main.replaceChildren(
    h("section", { class: "idle stack" },
      h("div", { class: `count ${queue.waiting ? "" : "zero"}` }, queue.waiting),
      h("h1", null, queue.waiting ? plural(queue.waiting, "осмотр ждёт", "осмотра ждут", "осмотров ждут") : "Очередь пуста"),
      h("p", { class: "muted" },
        queue.waiting
          ? `Дольше всех ждут уже ${fmt.duration(queue.oldest_wait_s)}`
          : "Новый осмотр появится здесь сам — страницу обновлять не нужно.",
      ),
      queue.waiting > 0 && h("div", null, action("Взять осмотр", "primary big", () => claim(true), { id: "claim" })),
      h("div", null, h("label", { class: "switch" }, auto, "Сразу открывать следующий осмотр")),
    ),
  );
}

function setAuto(value) {
  state.auto = value;
  localStorage.setItem(AUTO_KEY, value ? "1" : "0");
}

let claiming = false;
async function claim(byUser) {
  if (claiming || state.exam) return;
  claiming = true;
  try {
    const { exam } = await api("/api/medic/queue/claim", { method: "POST" });
    if (exam) return openExam(exam);
    if (byUser) toast("Этот осмотр уже взял другой медработник");
    showIdle();
  } catch (error) {
    handle(error);
  } finally {
    claiming = false;
  }
}

// ---------------------------------------------------------------- карточка осмотра

function openExam(view) {
  if (state.exam && state.exam.id === view.id) {
    // Тот же осмотр пришёл с двух сторон (очередь и «взять») — карточку и видео не пересоздаём.
    state.exam = view;
    return renderExam();
  }
  state.exam = view;
  state.draft = null;
  card = null;
  renderExam();
  watchExam(view.id, state.session);
}

function closeExam() {
  state.exam = null;
  state.draft = null;
  card = null;
  showIdle();
  refreshQueue(state.session);
}

async function refreshQueue(session) {
  try {
    const view = await api("/api/medic/queue");
    if (session !== state.session || state.exam) return;
    state.queue = view;
    await onQueue();
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) expire();
  }
}

// Следим за открытым осмотром: видео может прийти с опозданием, а осмотр,
// над которым думают слишком долго, сервер возвращает в очередь.
async function watchExam(id, session) {
  const mine = () => session === state.session && state.exam && state.exam.id === id;
  while (mine()) {
    try {
      const view = await api(`/api/medic/exams/${id}?v=${state.exam.version}&wait=20`);
      if (!mine()) return;
      if (view.state !== "in_review") return closeExam();
      if (view.version !== state.exam.version) {
        state.exam = view;
        renderExam();
      }
    } catch (error) {
      if (!mine()) return;
      if (error instanceof ApiError && error.status === 401) return expire();
      if (error instanceof ApiError && error.status === 404) {
        toast("Время на решение вышло — осмотр вернулся в очередь", "bad");
        return closeExam();
      }
      await sleep(3000);
    }
  }
}

function renderExam() {
  const view = state.exam;
  if (!card || card.id !== view.id) {
    card = {
      id: view.id,
      openedAt: performance.now(),
      mediaKey: null,
      media: h("div", { class: "media-col" }),
      info: h("div", { class: "stack" }),
      decision: h("div", { class: "decision" }),
    };
    ui.main.replaceChildren(h("div", { class: "exam", dataset: { examId: view.id } }, card.media, h("div", null, card.info, card.decision)));
    window.scrollTo(0, 0);
    const opened = card;
    setTimeout(() => card === opened && renderDecision(), GUARD_MS + 50);
  }
  // Видео не пересоздаём без нужды: иначе оно начнёт играть заново при каждом обновлении.
  const mediaKey = `${view.media.map((item) => item.id).join(",")}|${view.employee.photo_url ? 1 : 0}`;
  if (card.mediaKey !== mediaKey) {
    card.mediaKey = mediaKey;
    card.media.replaceChildren(...mediaPanel(view));
  }
  card.info.replaceChildren(...infoPanel(view));
  renderDecision();
}

function mediaPanel(view) {
  const video = view.media.find((item) => item.kind === "video");
  const photos = view.media.filter((item) => item.kind === "photo");
  const nodes = [];
  if (video) {
    const player = h("video", { src: video.url, controls: true, autoplay: true, muted: true, playsInline: true, preload: "auto" });
    const speeds = [1, 1.5, 2].map((rate) =>
      h("button", {
        type: "button",
        "aria-pressed": String(rate === 1),
        onclick: (event) => {
          player.playbackRate = rate;
          for (const other of event.target.parentNode.querySelectorAll("button")) other.setAttribute("aria-pressed", String(other === event.target));
        },
      }, `${num(rate, rate % 1 ? 1 : 0)}×`),
    );
    nodes.push(h("div", { class: "video-box" }, player), h("div", { class: "speed" }, "Скорость", speeds));
  } else {
    nodes.push(
      h("div", { class: "video-box" },
        h("div", { class: "none" },
          h("b", null, "Видеозаписи нет"),
          h("p", { class: "small", style: "margin-top:6px" }, "Терминал не передал запись осмотра. Если она дойдёт позже, появится здесь сама."),
        ),
      ),
    );
  }
  const figures = [];
  if (view.employee.photo_url) figures.push(photo(view.employee.photo_url, "Фото из карточки", "ref"));
  photos.forEach((item, index) => figures.push(photo(item.url, photos.length > 1 ? `На осмотре, кадр ${index + 1}` : "На осмотре")));
  if (figures.length) nodes.push(h("div", { class: "photos" }, figures));
  if (!view.employee.photo_url) {
    nodes.push(h("p", { class: "muted small" }, "Эталонного фото в карточке сотрудника нет — сверить личность не с чем."));
  }
  return nodes;
}

function photo(url, caption, cls = "") {
  return h("figure", { class: `photo ${cls}` },
    h("button", { type: "button", title: "Увеличить", onclick: () => lightbox(url, caption) }, h("img", { src: url, alt: caption })),
    h("figcaption", null, caption),
  );
}

function lightbox(url, caption) {
  const close = () => {
    overlay.remove();
    document.removeEventListener("keydown", onKey);
  };
  const onKey = (event) => event.key === "Escape" && close();
  const overlay = h("div", { class: "lightbox", role: "dialog", "aria-label": caption, onclick: close }, h("img", { src: url, alt: caption }));
  document.addEventListener("keydown", onKey);
  document.body.append(overlay);
}

// Какие отклонения относятся к какой строке таблицы показателей.
const ROW_FLAGS = {
  alcohol: ["alcohol_positive", "alcohol_trace"],
  blood_pressure: ["bp_high", "bp_low"],
  pulse: ["pulse_high", "pulse_low", "pulse_irregular"],
  temperature: ["temp_high"],
  complaints: ["complaints"],
};

function rowClass(view, row) {
  const found = view.flags.filter((flag) => ROW_FLAGS[row].includes(flag.code));
  if (found.some((flag) => flag.severity === "critical")) return "bad";
  return found.length ? "warn" : "";
}

function infoPanel(view) {
  const person = view.employee;
  const meta = [
    person.age !== null && `${person.age} ${plural(person.age, "год", "года", "лет")}`,
    person.personnel_no && `таб. № ${person.personnel_no}`,
    person.position,
    person.org_name,
  ].filter(Boolean).join(" · ");

  const flags = view.flags.length
    ? h("div", { class: "flags" }, view.flags.map((flag) => h("div", { class: `notice ${flag.severity === "critical" ? "bad" : "warn"}` }, flag.message)))
    : h("div", { class: "notice ok" }, "Показатели в пределах нормы, жалоб нет");

  return [
    h("section", { class: "card person" },
      h("h1", null, person.full_name),
      h("p", { class: "meta" }, meta),
      h("div", { class: "chips" },
        h("span", { class: "badge" }, `${view.kind_title} осмотр`),
        h("span", { class: "badge" }, `Терминал ${view.device.serial}`, view.device.location ? ` · ${view.device.location}` : ""),
        view.submitted_at && h("span", { class: "badge" }, `Измерения закончены в ${fmt.time(view.submitted_at)}`),
      ),
    ),
    flags,
    h("section", { class: "card" }, valuesTable(view), normsControl(view)),
    h("section", { class: "card stack" }, h("h3", null, "Прошлые осмотры"), historyTable(view)),
  ];
}

function conditionsText(c) {
  return [
    c.ambient_c != null && `${num(c.ambient_c, 1)} °C`,
    c.humidity_pct != null && `влажность ${num(c.humidity_pct, 0)} %`,
    c.lux != null && `свет ${num(c.lux, 0)} лк`,
    c.case_closed === true && "корпус закрыт",
    c.clock_synced === false && "часы терминала не сверены по сети",
  ].filter(Boolean).join(", ");
}

function valuesTable(view) {
  const norms = view.norms;
  const own = view.employee.individual_norms || {};
  const step = (kind) => view.steps.find((item) => item.kind === kind);
  const last = (kind) => view.measurements.filter((item) => item.kind === kind).pop();

  // Подпись под названием: каким прибором измерено и с какой попытки.
  const source = (kind) => {
    const measurement = last(kind);
    const parts = [];
    // Давление при отклонении измеряют повторно — медработник должен видеть все значения по порядку.
    const all = view.measurements.filter((item) => item.kind === kind);
    if (kind === "blood_pressure" && all.length > 1) {
      parts.push(`измерено ${all.length} раза: ${all.map((item) => `${item.data.systolic}/${item.data.diastolic} (${item.data.pulse})`).join(" → ")}`);
    }
    const failures = step(kind) ? step(kind).failures : 0;
    if (failures > 0) parts.push(`неудачных попыток: ${failures}`);
    const tool = measurement && measurement.instrument;
    if (tool && tool.model) parts.push(`${tool.model}${tool.serial ? ` № ${tool.serial}` : ""}`);
    if (tool && tool.verified_until) parts.push(`поверка до ${new Date(tool.verified_until).toLocaleDateString("ru-RU")}`);
    return parts.length ? h("span", { class: "sub" }, parts.join(" · ")) : null;
  };
  const row = (key, title, sub, value, unit, norm, ownNorm) =>
    h("tr", { class: rowClass(view, key), dataset: { row: key } },
      h("td", null, title, sub),
      h("td", { class: "v" }, value, unit && h("small", null, unit)),
      h("td", { class: "n" }, norm, ownNorm && h("span", { class: "sub" }, "индивидуальная норма")),
    );

  const results = view.results;
  const rows = [];
  for (const { kind } of view.steps) {
    const r = results[kind];
    if (kind === "alcohol") {
      rows.push(row("alcohol", "Алкоголь в выдохе", source(kind), r ? num(r.mg_per_l, 2) : "—", "мг/л", `не выше ${num(norms.alcohol_positive_mg_l, 2)}`));
    } else if (kind === "blood_pressure") {
      rows.push(
        row("blood_pressure", "Давление", source(kind), r ? `${r.systolic}/${r.diastolic}` : "—", "мм рт. ст.",
          `${norms.sys_min}–${norms.sys_max} / ${norms.dia_min}–${norms.dia_max}`,
          ["sys_min", "sys_max", "dia_min", "dia_max"].some((name) => name in own)),
        row("pulse", "Пульс", r && r.irregular_pulse ? h("span", { class: "sub" }, "тонометр отметил аритмию") : null,
          r ? r.pulse : "—", "уд/мин", `${norms.pulse_min}–${norms.pulse_max}`,
          ["pulse_min", "pulse_max"].some((name) => name in own)),
      );
    } else if (kind === "temperature") {
      rows.push(row("temperature", "Температура", source(kind), r ? num(r.celsius, 1) : "—", "°C", `не выше ${num(norms.temp_max_c, 1)}`));
    }
  }
  const complaints = view.complaints;
  rows.push(
    h("tr", { class: rowClass(view, "complaints"), dataset: { row: "complaints" } },
      h("td", null, "Жалобы"),
      h("td", { colspan: 2 }, !complaints ? "Не опрошен" : complaints.has_complaints ? complaints.text || "Есть, без описания" : "Нет"),
    ),
  );
  // Условия, в которых шли измерения: терминал сам следит за воздухом, светом и своим корпусом.
  const conditions = conditionsText(view.device.conditions || {});
  if (conditions) {
    rows.push(
      h("tr", { dataset: { row: "conditions" } },
        h("td", null, "Условия в помещении", h("span", { class: "sub" }, "по датчикам терминала")),
        h("td", { colspan: 2 }, conditions),
      ),
    );
  }
  return h("table", { class: "values" },
    h("thead", null, h("tr", null, h("th", null, "Показатель"), h("th", null, "Результат"), h("th", { style: "text-align:right" }, "Норма"))),
    h("tbody", null, rows),
  );
}

function normsControl(view) {
  // Нормы влияют только на ещё не решённый осмотр; после подписи заключение заморожено.
  if (view.decision) return null;
  const own = view.employee.individual_norms || {};
  const isSet = Object.keys(own).length > 0;
  return h("div", { class: "norms-control" },
    action(isSet ? "Изменить индивидуальную норму" : "Задать индивидуальную норму", "ghost small", () => editNorms(view)),
    isSet && h("span", { class: "sub" }, "границы давления и пульса заданы персонально"),
  );
}

// Форма индивидуальных границ давления и пульса. Отдельное окно над карточкой: не исчезает,
// когда карточка перерисовывается от обновления по сети.
function editNorms(view) {
  const own = view.employee.individual_norms || {};
  const base = view.norms; // действующие сейчас границы — показываем как подсказку
  const inputs = {};
  const field = (title, lo, hi) => {
    const mk = (name) => {
      const el = h("input", {
        type: "number", inputMode: "numeric", value: name in own ? String(own[name]) : "",
        placeholder: String(base[name]),
        "aria-label": `${title}: ${name.endsWith("min") ? "нижняя" : "верхняя"} граница`,
      });
      inputs[name] = el;
      return el;
    };
    return h("label", null, h("span", null, title), h("div", { class: "pair" }, mk(lo), "–", mk(hi)));
  };
  const form = h("div", { class: "norms-form" },
    field("Систолическое", "sys_min", "sys_max"),
    field("Диастолическое", "dia_min", "dia_max"),
    field("Пульс", "pulse_min", "pulse_max"),
  );
  const collect = () => {
    const out = {};
    for (const [name, el] of Object.entries(inputs)) {
      const raw = el.value.trim();
      if (raw !== "") out[name] = Number(raw);
    }
    return out;
  };
  const put = (data) => api(`/api/medic/employees/${view.employee.id}/norms`, { method: "PUT", body: data });
  const close = () => { overlay.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (event) => event.key === "Escape" && close();
  // Сохранение и сброс обёрнуты action(): он сам блокирует кнопку и показывает ошибку.
  const save = action("Сохранить", "primary", async () => {
    await put(collect());
    close();
    toast("Индивидуальная норма сохранена — подсветка обновлена", "ok");
  });
  const reset = action("Сбросить к общим", "ghost", async () => {
    await put({});
    close();
    toast("Вернули общие границы", "ok");
  });
  const dialog = h("div", {
    class: "modal", role: "dialog", "aria-modal": "true",
    "aria-label": "Индивидуальная норма давления и пульса", onclick: (event) => event.stopPropagation(),
  },
    h("h2", null, "Индивидуальная норма давления и пульса"),
    h("p", { class: "muted small" },
      "Для людей с устойчиво повышенным или пониженным давлением можно задать персональные границы — " +
      "они заменят общие при подсветке отклонений и в списке замечаний. Порог алкоголя и температуры " +
      "не меняется. Пустое поле — общая граница."),
    form,
    h("div", { class: "modal-actions" },
      save,
      Object.keys(own).length ? reset : false,
      h("button", { class: "btn ghost", type: "button", onclick: close }, "Отмена"),
    ),
  );
  const overlay = h("div", { class: "modal-overlay", onclick: close }, dialog);
  document.addEventListener("keydown", onKey);
  document.body.append(overlay);
  const first = form.querySelector("input");
  if (first) first.focus();
}

function historyTable(view) {
  if (!view.history.length) return h("p", { class: "muted small" }, "Раньше этот человек осмотры в системе не проходил.");
  return h("table", { class: "history" },
    h("thead", null, h("tr", null, ["Дата", "Вид", "Алкоголь", "АД", "Пульс", "Темп.", "Итог"].map((title) => h("th", null, title)))),
    h("tbody", null,
      view.history.map((item) => {
        const r = item.results;
        const bp = r.blood_pressure;
        return h("tr", null,
          h("td", null, fmt.dateTime(item.created_at)),
          h("td", null, item.kind_title),
          h("td", null, r.alcohol ? num(r.alcohol.mg_per_l, 2) : "—"),
          h("td", null, bp ? `${bp.systolic}/${bp.diastolic}` : "—"),
          h("td", null, bp ? bp.pulse : "—"),
          h("td", null, r.temperature ? num(r.temperature.celsius, 1) : "—"),
          h("td", null,
            h("span", { class: `badge ${item.decision === "admitted" ? "ok" : "bad"}`, title: item.reasons.join("; ") },
              item.decision === "admitted" ? "Допущен" : "Не допущен"),
          ),
        );
      }),
    ),
  );
}

// ---------------------------------------------------------------- решение

// Причины, которые стоит отметить заранее, — по найденным отклонениям.
const FLAG_REASONS = {
  alcohol_positive: "alcohol",
  bp_high: "bp",
  bp_low: "bp",
  pulse_high: "pulse",
  pulse_low: "pulse",
  temp_high: "temperature",
  complaints: "complaints",
  video_missing: "no_video",
};

function setDraft(draft) {
  state.draft = draft;
  renderDecision();
  if (draft && card) card.decision.scrollIntoView({ block: "end", behavior: "smooth" });
}

function renderDecision() {
  if (!card || !state.exam) return;
  const view = state.exam;
  const draft = state.draft;
  // Послерейсовый и послесменный осмотр по приказу 266н не «допускают к работе», а фиксируют,
  // выявлены ли признаки. Решение то же (admitted/not_admitted) — меняются только формулировки.
  const post = view.kind === "post_trip" || view.kind === "post_shift";
  const critical = view.flags.filter((flag) => flag.severity === "critical");
  const noVideo = view.require_video && !view.video_ready;
  const cannotSign = state.me.signing !== "dev";
  const guarded = performance.now() - card.openedAt < GUARD_MS;
  const nodes = [];

  if (!draft) {
    const hint = cannotSign
      ? "Электронная подпись не подключена"
      : noVideo
        ? post
          ? "Без видеозаписи «признаков нет» не подтвердить — только зафиксировать признаки или вернуть в очередь"
          : "Без видеозаписи допустить нельзя — только не допустить или вернуть в очередь"
        : "Решение подписывается и отправляется работнику сразу";
    nodes.push(
      h("div", { class: "main" },
        action(post ? "Признаков нет" : "Допустить", "big admit", () => (critical.length ? setDraft({ mode: "admit", comment: "" }) : submit("admitted")), {
          id: "admit",
          disabled: guarded || cannotSign || noVideo,
        }),
        h("button", {
          class: "btn big danger", type: "button", id: "refuse", disabled: guarded || cannotSign,
          onclick: () => setDraft({
            mode: "refuse",
            reasons: new Set(view.flags.map((flag) => FLAG_REASONS[flag.code]).filter(Boolean)),
            comment: "",
          }),
        }, post ? "Выявлены признаки" : "Не допустить"),
      ),
      h("div", { class: "foot" }, h("span", null, hint), action("Вернуть в очередь", "ghost small", release)),
    );
  } else if (draft.mode === "admit") {
    nodes.push(
      h("div", { class: "notice bad" },
        h("b", null, post ? "Есть отклонения. Подтвердить, что признаков нет?" : "Есть отклонения. Допустить всё равно?"),
        h("ul", { style: "margin:6px 0 0;padding-left:20px" }, critical.map((flag) => h("li", null, flag.message))),
      ),
      commentBox(draft, post ? "Почему признаков нет (необязательно)" : "Почему допускаете (необязательно)"),
      h("div", { class: "main", style: "margin-top:12px" },
        action(post ? "Да, признаков нет" : "Да, допустить", "big admit", () => submit("admitted"), { id: "admit-confirm" }),
        h("button", { class: "btn big", type: "button", onclick: () => setDraft(null) }, "Назад"),
      ),
    );
  } else {
    nodes.push(
      h("h3", null, post ? "Выявленные признаки" : "Причина недопуска"),
      h("div", { class: "reasons", style: "margin-top:8px" },
        view.reasons_catalog.map((reason) =>
          h("label", null,
            h("input", {
              type: "checkbox", value: reason.code, checked: draft.reasons.has(reason.code),
              onchange: (event) => (event.target.checked ? draft.reasons.add(reason.code) : draft.reasons.delete(reason.code)),
            }),
            reason.title,
          ),
        ),
      ),
      commentBox(draft, "Комментарий (необязательно)"),
      h("div", { class: "main", style: "margin-top:12px" },
        action(post ? "Подписать: выявлены признаки" : "Подписать: не допущен", "big danger", () => submit("not_admitted"), { id: "refuse-confirm" }),
        h("button", { class: "btn big", type: "button", onclick: () => setDraft(null) }, "Назад"),
      ),
    );
  }
  card.decision.classList.toggle("open", Boolean(draft));
  card.decision.replaceChildren(...nodes);
}

function commentBox(draft, placeholder) {
  return h("textarea", {
    placeholder, value: draft.comment, maxLength: 2000, style: "margin-top:10px;min-height:64px",
    oninput: (event) => (draft.comment = event.target.value),
  });
}

// Подпись текста заключения. Возвращает подпись в base64 или undefined, если подписывает сервер.
async function sign(_payload) {
  // В режиме разработки сервер сам ставит тестовую подпись — здесь делать нечего.
  if (state.me.signing === "dev") return undefined;
  // Сюда встраивается подпись УКЭП в браузере (КриптоПро ЭЦП Browser plug-in):
  // на вход — точный текст заключения, на выход — отсоединённая подпись CAdES-BES в base64.
  throw new ApiError(0, "no_signer", "Электронная подпись на этом рабочем месте не подключена");
}

async function submit(decision) {
  const view = state.exam;
  const draft = state.draft;
  const post = view.kind === "post_trip" || view.kind === "post_shift";
  const reasons = decision === "not_admitted" ? [...draft.reasons] : [];
  if (decision === "not_admitted" && !reasons.length) {
    toast(post ? "Отметьте хотя бы один выявленный признак" : "Отметьте хотя бы одну причину недопуска", "bad");
    return;
  }
  const base = `/api/medic/exams/${view.id}/decision`;
  const prepared = await api(`${base}/prepare`, { method: "POST", body: { decision, reasons, comment: draft ? draft.comment : "" } });
  const signature = await sign(prepared.payload);
  const done = await api(`${base}/commit`, { method: "POST", body: { payload_sha256: prepared.sha256, signature } });
  const outcome = post
    ? decision === "admitted"
      ? "признаков нет"
      : "выявлены признаки"
    : decision === "admitted"
      ? "допущен"
      : "не допущен";
  toast(`${view.employee.full_name}: ${outcome}. Заключение № ${done.decision.conclusion_no}`, decision === "admitted" ? "" : "bad");
  closeExam();
}

async function release() {
  await api(`/api/medic/exams/${state.exam.id}/release`, { method: "POST" });
  // Иначе этот же осмотр тут же вернётся к нам как самый старый в очереди.
  if (state.auto) {
    setAuto(false);
    toast("Осмотр возвращён в очередь. Автоматическое открытие выключено");
  } else {
    toast("Осмотр возвращён в очередь");
  }
  closeExam();
}

start();
