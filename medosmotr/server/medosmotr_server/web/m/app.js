// Приложение водителя. Открывается в браузере телефона по QR-коду с экрана терминала:
// ставить ничего не нужно. Телефон — это «пульт»: измеряет и снимает видео сам терминал.

import { ApiError, STEP_TITLES, fmt, h, makeApi, sleep, toast } from "/static/api.js";

const api = makeApi("medosmotr.driver.token");
const root = document.getElementById("app");
const PAIR_KEY = "medosmotr.pair";

const state = {
  pairToken: null,
  device: null,
  me: null,
  examId: null,
  kind: "pre_trip",
  complaints: { open: false, text: "" },
  busy: false,
};

const HOW = {
  alcohol: "Возьмите новый мундштук. По сигналу дуйте ровно и без перерыва 4–5 секунд.",
  blood_pressure: "Сядьте, наденьте манжету на плечо, руку положите на стол. Не разговаривайте и не двигайтесь.",
  temperature: "Поднесите лоб к датчику на расстояние 3–5 см и замрите.",
};

const CANCEL_TEXT = {
  by_employee: "Вы отменили осмотр.",
  idle_timeout: "Время осмотра истекло.",
  measurement_failed: "Измерение не удалось выполнить за три попытки. Сообщите ответственному за терминал.",
  superseded: "Осмотр был начат заново.",
  device_restarted: "Терминал перезагрузился, осмотр прерван.",
};

// ---------------------------------------------------------------- каркас

function screen(...children) {
  root.replaceChildren(
    h("header", { class: "brand" },
      h("span", { class: "dot" }),
      "Медосмотр",
      state.me && h("span", { class: "who" }, state.me.employee.short_name),
    ),
    // Как и h(): ложные дети (из условий вида `cond && ...`) не превращаются в текст «false».
    ...children.filter((child) => child !== false && child !== null && child !== undefined),
  );
  window.scrollTo(0, 0);
}

function terminalLine() {
  if (!state.device) return null;
  return h("p", { class: "terminal" }, `Терминал ${state.device.serial}`, state.device.location ? ` · ${state.device.location}` : "");
}

function waiting(text, sub) {
  return h("div", { class: "center" }, h("div", { class: "spinner" }), h("h2", null, text), sub && h("p", { class: "lead" }, sub));
}

// Кнопка, которая не даёт нажать себя дважды, пока идёт запрос.
function action(label, cls, fn) {
  const button = h("button", { class: `btn ${cls}`, type: "button" }, label);
  button.addEventListener("click", async () => {
    if (state.busy) return;
    state.busy = true;
    button.disabled = true;
    try {
      await fn();
    } catch (error) {
      await onError(error);
    } finally {
      state.busy = false;
      button.disabled = false;
    }
  });
  return button;
}

async function onError(error) {
  if (!(error instanceof ApiError)) throw error;
  if (error.status === 401) {
    api.setToken(null);
    state.me = null;
    toast("Нужно войти заново", "bad");
    return route();
  }
  if (error.code === "pairing_expired") return needQr("QR-код устарел");
  toast(error.message, "bad");
}

// ---------------------------------------------------------------- маршрут

async function route() {
  if (!api.token()) return state.pairToken ? showLogin() : needQr();
  try {
    state.me = await api("/api/driver/me");
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      api.setToken(null);
      return route();
    }
    return showOffline(error);
  }
  if (state.me.open_exam_id) return watchExam(state.me.open_exam_id);
  if (!state.pairToken) return needQr();
  try {
    state.device = (await api("/api/driver/pair", { method: "POST", body: { token: state.pairToken } })).device;
  } catch (error) {
    if (error instanceof ApiError && error.code === "pairing_expired") return needQr("QR-код устарел");
    return showOffline(error);
  }
  return state.me.employee.consent_given ? showStart() : showConsent();
}

function forgetPairing() {
  state.pairToken = null;
  state.device = null;
  sessionStorage.removeItem(PAIR_KEY);
}

function needQr(title = "Отсканируйте QR-код") {
  forgetPairing();
  screen(
    h("div", { class: "center" },
      h("h1", null, title),
      h("p", { class: "lead" }, "Наведите камеру телефона на QR-код на экране терминала. Код обновляется каждую минуту."),
    ),
    api.token() && h("div", { class: "bottom" }, action("Выйти из учётной записи", "ghost", logout)),
  );
}

function showOffline(error) {
  screen(
    h("div", { class: "center" },
      h("h1", null, "Нет связи"),
      h("p", { class: "lead" }, error instanceof ApiError ? error.message : "Не удалось связаться с сервером"),
    ),
    h("div", { class: "bottom" }, action("Повторить", "primary big block", route)),
  );
}

async function logout() {
  try {
    await api("/api/driver/auth/logout", { method: "POST" });
  } catch (error) {
    // Сессия могла уже истечь — выходим в любом случае.
  }
  api.setToken(null);
  state.me = null;
  needQr();
}

// ---------------------------------------------------------------- вход

function showLogin() {
  const phone = h("input", {
    class: "phone-input", type: "tel", inputMode: "tel", autocomplete: "tel", placeholder: "+7 999 123-45-67",
    value: state.phone || "+7 ", "aria-label": "Номер телефона",
  });
  const form = h("form", { class: "stack" },
    h("h1", null, "Вход"),
    h("p", { class: "lead" }, "Введите номер телефона, который указан у работодателя. Мы пришлём код в SMS."),
    phone,
    h("button", { class: "btn primary big block", type: "submit" }, "Получить код"),
  );
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (state.busy) return;
    state.busy = true;
    try {
      state.phone = phone.value;
      const reply = await api("/api/driver/auth/code", { method: "POST", body: { phone: phone.value } });
      showCode(reply.dev_code);
    } catch (error) {
      await onError(error);
    } finally {
      state.busy = false;
    }
  });
  screen(form);
  phone.focus();
}

function showCode(devCode) {
  const code = h("input", {
    class: "code-input", type: "text", inputMode: "numeric", autocomplete: "one-time-code", maxLength: 6,
    placeholder: "······", value: devCode || "", "aria-label": "Код из SMS",
  });
  const form = h("form", { class: "stack" },
    h("h1", null, "Код из SMS"),
    h("p", { class: "lead" }, `Отправили на ${state.phone.trim()}. Если номер не зарегистрирован работодателем, код не придёт.`),
    code,
    devCode && h("p", { class: "notice warn small" }, "Режим разработки: SMS не отправляется, код подставлен автоматически."),
    h("button", { class: "btn primary big block", type: "submit" }, "Войти"),
    h("button", { class: "btn ghost block", type: "button", onclick: showLogin }, "Изменить номер"),
  );
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (state.busy) return;
    state.busy = true;
    try {
      const reply = await api("/api/driver/auth/verify", { method: "POST", body: { phone: state.phone, code: code.value } });
      api.setToken(reply.token);
      await route();
    } catch (error) {
      await onError(error);
      code.select();
    } finally {
      state.busy = false;
    }
  });
  screen(form);
  code.focus();
}

// ---------------------------------------------------------------- согласие и начало

function showConsent() {
  screen(
    terminalLine(),
    h("div", { class: "card consent" },
      h("h2", null, "Согласие"),
      h("ul", null,
        h("li", null, "на обработку персональных данных, включая сведения о состоянии здоровья;"),
        h("li", null, "на проведение медицинского осмотра с использованием медицинских изделий;"),
        h("li", null, "на видеозапись осмотра и её передачу медицинскому работнику."),
      ),
      h("p", { class: "muted small", style: "margin-top:12px" }, "Результат осмотра получает ваш работодатель. Согласие даётся один раз."),
    ),
    h("div", { class: "bottom" },
      action("Согласен", "primary big block", async () => {
        await api("/api/driver/consent", { method: "POST" });
        state.me.employee.consent_given = true;
        showStart();
      }),
    ),
  );
}

function showStart() {
  const kinds = h("div", { class: "seg", role: "radiogroup", "aria-label": "Вид осмотра" },
    state.me.exam_kinds.map((kind) =>
      h("label", null,
        h("input", { type: "radio", name: "kind", value: kind.code, checked: kind.code === state.kind, onchange: () => (state.kind = kind.code) }),
        h("span", null, kind.title),
      ),
    ),
  );
  screen(
    h("div", { class: "stack" },
      h("h1", null, "Начнём осмотр"),
      terminalLine(),
      h("p", { class: "lead" }, "Осмотр займёт около двух минут: жалобы, алкотест, давление и температура."),
      h("h3", { style: "margin-top:22px" }, "Вид осмотра"),
      kinds,
    ),
    h("div", { class: "bottom" },
      action("Начать осмотр", "primary big block", async () => {
        const exam = await api("/api/driver/exams", { method: "POST", body: { token: state.pairToken, kind: state.kind } });
        // Код из QR одноразовый — больше он не нужен.
        sessionStorage.removeItem(PAIR_KEY);
        state.pairToken = null;
        state.complaints = { open: false, text: "" };
        keepAwake();
        watchExam(exam.id, exam);
      }),
    ),
  );
}

// Пока идёт осмотр, экран телефона не должен гаснуть.
let wakeLock = null;
async function keepAwake() {
  try {
    wakeLock = await navigator.wakeLock?.request("screen");
  } catch (error) {
    // Не все браузеры это умеют — не страшно.
  }
}

// ---------------------------------------------------------------- осмотр

const FINAL = new Set(["completed", "cancelled", "expired"]);

async function watchExam(id, first) {
  state.examId = id;
  let version = -1;
  if (first) {
    version = first.version;
    renderExam(first);
  }
  while (state.examId === id) {
    try {
      const view = await api(`/api/driver/exams/${id}?v=${version}&wait=20`);
      if (state.examId !== id) return;
      if (view.version !== version) {
        version = view.version;
        renderExam(view);
      }
      if (FINAL.has(view.state)) return;
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 404)) {
        state.examId = null;
        return error.status === 401 ? onError(error) : needQr();
      }
      await sleep(2000); // связь моргнула — пробуем снова
    }
  }
}

async function post(path, body) {
  const view = await api(`/api/driver/exams/${state.examId}${path}`, { method: "POST", body: body || {} });
  renderExam(view);
}

function stepValue(step) {
  const r = step.result;
  if (!r) return null;
  if (step.kind === "alcohol") return fmt.alcohol(r);
  if (step.kind === "temperature") return fmt.temperature(r);
  return h("span", null, fmt.pressure(r), h("div", { class: "step-sub" }, `пульс ${r.pulse}`));
}

// Последнее полученное состояние осмотра: по нему экран перерисовывается без запроса к серверу.
let lastView = null;

// Обратный отсчёт до повторного измерения: раз в секунду обновляет только цифры и кнопку.
let repeatTimer = null;

function renderExam(view) {
  lastView = view;
  // Момент, когда это состояние пришло с сервера: от него идёт отсчёт до повторного измерения.
  if (!view.receivedAt) view.receivedAt = Date.now();
  clearInterval(repeatTimer);
  repeatTimer = null;
  if (!state.device) state.device = view.device;
  const head = [h("h1", null, `${view.kind_title} осмотр`), terminalLine()];

  if (view.state === "completed") return renderVerdict(view);

  if (view.state === "cancelled" || view.state === "expired") {
    state.examId = null;
    wakeLock?.release?.();
    screen(
      h("div", { class: "center" },
        h("h1", null, view.state === "expired" ? "Время осмотра истекло" : "Осмотр отменён"),
        h("p", { class: "lead" }, CANCEL_TEXT[view.cancel_reason] || "Осмотр прерван."),
        h("p", { class: "lead" }, "Чтобы начать заново, отсканируйте QR-код на терминале."),
      ),
    );
    return;
  }

  if (view.state === "paused") return renderPaused(view, head);

  if (view.state !== "in_progress") {
    const saving = view.state === "finishing";
    screen(
      ...head,
      waiting(
        saving ? "Сохраняем запись осмотра" : "Данные у медработника",
        saving ? "Ещё несколько секунд" : "Обычно решение приходит за одну-две минуты. От терминала можно отойти — результат появится здесь.",
      ),
      resultSummary(view),
    );
    return;
  }

  // Вопрос о жалобах задаётся сразу: пока терминал включает камеру, человек уже отвечает.
  if (!view.complaints_done) {
    screen(...head, complaintsForm(), cancelButton());
    return;
  }

  if (!view.device_ready) {
    screen(...head, waiting("Терминал готовится", "Встаньте перед камерой терминала"));
    return;
  }

  // Сначала то, что ещё не измерено; ожидающее повторного измерения — в последнюю очередь.
  const current =
    view.steps.find((step) => step.status !== "done" && step.status !== "repeat") ||
    view.steps.find((step) => step.status === "repeat");
  screen(
    ...head,
    h("div", { class: "steps" }, view.steps.map((step, index) => stepCard(step, index, step === current, view))),
    cancelButton(),
  );
}

function renderPaused(view, head) {
  // На паузе человек отходит от терминала — экран телефона может гаснуть.
  wakeLock?.release?.();
  const step = view.steps.find((s) => s.status === "repeat");
  const hasToken = Boolean(state.pairToken);
  const countdown = h("b", { class: "num" });
  const hint = h("p", { class: "step-how" });
  // state.busy и ошибки берёт на себя action(); здесь — только само действие.
  const again = action("Продолжить измерение", "primary big block", async () => {
    const resumed = await api(`/api/driver/exams/${view.id}/resume`, { method: "POST", body: { token: state.pairToken } });
    sessionStorage.removeItem(PAIR_KEY);
    state.pairToken = null;
    keepAwake();
    renderExam(resumed);
  });
  const refuse = action("Отказаться от повторного измерения", "ghost block", async () => {
    if (!confirm("Без повторного измерения медработник будет решать по первому результату. Отказаться?")) return;
    await post(`/steps/${step.kind}/skip-repeat`);
  });
  const tick = () => {
    const wait = secondsLeft(view, step.repeat_in_s);
    const left = secondsLeft(view, step.repeat_left_s);
    again.disabled = wait > 0 || state.busy;
    if (wait > 0) {
      countdown.textContent = clock(wait);
      hint.replaceChildren("Отдохните. Вернуться к измерению можно через ", countdown, ".");
    } else if (hasToken) {
      countdown.textContent = clock(left);
      hint.replaceChildren("Можно продолжить. Сделайте это в течение ", countdown, " — иначе будет учтён первый результат.");
    } else {
      countdown.textContent = clock(left);
      hint.replaceChildren("Подойдите к терминалу и отсканируйте QR-код. Осталось времени: ", countdown, ".");
    }
  };
  tick();
  repeatTimer = setInterval(tick, 1000);
  screen(
    ...head,
    h("div", { class: "card stack" },
      h("h2", null, "Перерыв перед повторным измерением"),
      h("p", { class: "notice warn" }, "Давление или пульс вне нормы. По правилам осмотра его измеряют повторно после отдыха — от 5 до 10 минут."),
      h("p", { class: "lead" }, "Терминал сейчас свободен: пока вы отдыхаете, им может воспользоваться другой работник. Посидите спокойно, не разговаривайте."),
      hint,
      hasToken && again,
      !hasToken && h("p", { class: "muted" }, "Чтобы продолжить осмотр, вернитесь к терминалу и снова отсканируйте QR-код."),
      refuse,
    ),
  );
}

function complaintsForm() {
  const draft = state.complaints;
  if (!draft.open) {
    return h("div", { class: "card stack" },
      h("h2", null, "Есть ли жалобы на самочувствие?"),
      h("p", { class: "muted" }, "Головная боль, слабость, боль в груди, недомогание — сообщите о любом."),
      action("Жалоб нет", "primary big block", () => post("/complaints", { has_complaints: false })),
      h("button", { class: "btn big block", type: "button", onclick: () => { draft.open = true; renderAgain(); } }, "Есть жалобы"),
    );
  }
  const text = h("textarea", { placeholder: "Опишите, что беспокоит", value: draft.text, oninput: (event) => (draft.text = event.target.value) });
  setTimeout(() => text.focus(), 0);
  return h("div", { class: "card stack" },
    h("h2", null, "Что вас беспокоит?"),
    text,
    action("Продолжить", "primary big block", async () => {
      if (!draft.text.trim()) return toast("Опишите жалобу в двух словах", "bad");
      await post("/complaints", { has_complaints: true, text: draft.text });
    }),
    h("button", { class: "btn ghost block", type: "button", onclick: () => { draft.open = false; renderAgain(); } }, "Назад"),
  );
}

function renderAgain() {
  if (lastView) renderExam(lastView);
}

const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

// Сколько секунд осталось до момента, который сервер назвал как «через N секунд».
const secondsLeft = (view, seconds) => Math.max(0, Math.ceil(seconds - (Date.now() - view.receivedAt) / 1000));

function repeatBody(step, view) {
  const countdown = h("b", { class: "num" });
  const hint = h("p", { class: "step-how" });
  const again = action("Измерить повторно", "primary big block", () => post(`/steps/${step.kind}/start`));
  const refuse = action("Отказаться от повторного измерения", "ghost block", async () => {
    if (!confirm("Без повторного измерения медработник будет решать по первому результату. Отказаться?")) return;
    await post(`/steps/${step.kind}/skip-repeat`);
  });
  const tick = () => {
    const wait = secondsLeft(view, step.repeat_in_s);
    const left = secondsLeft(view, step.repeat_left_s);
    again.disabled = wait > 0 || state.busy;
    if (wait > 0) {
      countdown.textContent = clock(wait);
      hint.replaceChildren("Повторное измерение через ", countdown, ". Посидите спокойно, не разговаривайте.");
    } else {
      countdown.textContent = clock(left);
      hint.replaceChildren("Можно измерять. Сделайте это в течение ", countdown, " — иначе будет учтён первый результат.");
    }
  };
  tick();
  repeatTimer = setInterval(tick, 1000);
  return [
    h("p", { class: "notice warn" }, "Показатель вне нормы. По правилам осмотра его измеряют повторно после отдыха."),
    hint,
    again,
    refuse,
  ];
}

function stepCard(step, index, isCurrent, view) {
  const cls = ["step", step.status, isCurrent ? "current" : ""].join(" ");
  const mark =
    step.status === "done" ? "✓" : step.status === "repeat" ? "↻" : step.status === "failed" && !isCurrent ? "!" : String(index + 1);
  const card = h("section", { class: cls },
    h("div", { class: "step-head" },
      h("span", { class: "step-mark", "aria-hidden": "true" }, mark),
      h("span", { class: "step-title" }, STEP_TITLES[step.kind] || step.kind,
        step.status === "repeat" && !isCurrent && h("div", { class: "step-sub" }, "будет измерено повторно")),
      h("span", { class: "step-value" }, stepValue(step)),
    ),
  );
  if (!isCurrent) return card;

  const body = h("div", { class: "step-body" });
  if (step.status === "repeat") {
    body.append(...repeatBody(step, view));
  } else if (step.status === "running") {
    const progress = step.progress || {};
    body.append(
      h("p", { class: "live" }, progress.message || "Приготовьтесь…"),
      h("div", { class: "bar" }, h("div", { style: `width:${progress.percent ?? 3}%` })),
    );
  } else {
    const left = view.max_attempts - step.failures;
    if (step.status === "failed") {
      body.append(h("p", { class: "notice bad" }, step.error || "Измерение не удалось", ` Осталось попыток: ${left}.`));
    }
    body.append(
      h("p", { class: "step-how" }, HOW[step.kind] || ""),
      action(step.status === "failed" ? "Повторить измерение" : step.repeats > 0 ? "Измерить повторно" : "Начать измерение", "primary big block", () => post(`/steps/${step.kind}/start`)),
    );
  }
  card.append(body);
  return card;
}

function cancelButton() {
  return h("div", { class: "bottom" },
    action("Отменить осмотр", "ghost block", async () => {
      if (!confirm("Отменить осмотр? Его придётся начать заново.")) return;
      await post("/cancel");
    }),
  );
}

function resultSummary(view) {
  const cells = view.steps.filter((step) => step.result).map((step) => {
    const r = step.result;
    const value = step.kind === "alcohol" ? fmt.alcohol(r) : step.kind === "temperature" ? fmt.temperature(r) : `${fmt.pressure(r)} · ${r.pulse}`;
    return h("div", null, h("b", null, value), h("span", null, STEP_TITLES[step.kind]));
  });
  return cells.length ? h("div", { class: "summary" }, cells) : null;
}

function renderVerdict(view) {
  wakeLock?.release?.();
  const d = view.decision;
  const admitted = d.result === "admitted";
  const acked = Boolean(d.acknowledged_at);
  // Пока работник не подтвердил ознакомление, id осмотра ещё нужен для запроса подписи.
  state.examId = acked ? null : view.id;
  // Послерейсовый и послесменный осмотр не «допускают к работе»: по приказу 266н они фиксируют,
  // выявлены ли признаки воздействия вредных факторов и опьянения.
  const post = view.kind === "post_trip" || view.kind === "post_shift";
  const big = post ? (admitted ? "Осмотр пройден" : "Выявлены признаки") : admitted ? "Допущен" : "Не допущен";
  const sub = post
    ? admitted
      ? "Признаков не выявлено"
      : ""
    : admitted
      ? "К исполнению трудовых обязанностей"
      : "К работе приступать нельзя";
  screen(
    h("div", { class: `verdict ${admitted ? "ok" : "bad"}` },
      h("div", { class: "big" }, big),
      sub && h("div", { class: "sub" }, sub),
    ),
    !admitted && d.reasons.length > 0 && h("div", { class: "notice bad" }, post ? "Выявленные признаки: " : "Причина: ", d.reasons.map((reason) => reason.title).join("; "), d.comment ? `. ${d.comment}` : ""),
    resultSummary(view),
    h("div", { class: "card" },
      h("dl", { class: "facts" },
        h("dt", null, "Вид осмотра"), h("dd", null, view.kind_title),
        h("dt", null, "Медработник"), h("dd", null, d.medic_name || "—"),
        h("dt", null, "Время"), h("dd", null, fmt.dateTime(d.decided_at)),
        h("dt", null, "Заключение №"), h("dd", { class: "num" }, d.conclusion_no),
      ),
    ),
    acked
      ? h("div", { class: "bottom" },
          h("p", { class: "ack-done" }, "Вы подтвердили ознакомление · ", fmt.dateTime(d.acknowledged_at)),
          h("button", { class: "btn big block", type: "button", onclick: () => { state.examId = null; needQr("Осмотр завершён"); } }, "Готово"),
        )
      : h("div", { class: "bottom" },
          h("p", { class: "ack-ask" }, "Нажимая кнопку, вы подтверждаете, что ознакомлены с заключением. Это ваша простая электронная подпись."),
          action("С заключением ознакомлен(а)", "big block", async () => {
            renderExam(await api(`/api/driver/exams/${view.id}/acknowledge`, { method: "POST", body: {} }));
          }),
        ),
  );
}

// ---------------------------------------------------------------- запуск

const params = new URLSearchParams(location.search);
if (params.get("t")) {
  sessionStorage.setItem(PAIR_KEY, params.get("t"));
  // Код из адресной строки убираем сразу: он не должен остаться в истории браузера.
  history.replaceState(null, "", location.pathname);
}
state.pairToken = sessionStorage.getItem(PAIR_KEY);
route();
