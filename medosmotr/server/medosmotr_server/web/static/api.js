// Общая обвязка для всех трёх интерфейсов: запросы к API, долгое ожидание, мелкие помощники.

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function makeApi(tokenKey) {
  const api = async (path, { method = "GET", body, raw, signal } = {}) => {
    const headers = {};
    const token = localStorage.getItem(tokenKey);
    if (token) headers.Authorization = `Bearer ${token}`;
    let payload;
    if (raw !== undefined) {
      payload = raw.body;
      headers["Content-Type"] = raw.type;
    } else if (body !== undefined) {
      payload = JSON.stringify(body);
      headers["Content-Type"] = "application/json";
    }
    let response;
    try {
      response = await fetch(path, { method, headers, body: payload, signal, cache: "no-store" });
    } catch (error) {
      if (error.name === "AbortError") throw error;
      throw new ApiError(0, "network", "Нет связи с сервером. Проверьте интернет");
    }
    if (response.status === 204) return null;
    const type = response.headers.get("content-type") || "";
    if (!response.ok) {
      let code = "http_error";
      let message = `Ошибка сервера (${response.status})`;
      if (type.includes("json")) {
        const data = await response.json().catch(() => null);
        if (data && data.error) ({ code, message } = data.error);
      }
      throw new ApiError(response.status, code, message);
    }
    return type.includes("json") ? response.json() : response.blob();
  };
  api.token = () => localStorage.getItem(tokenKey);
  api.setToken = (value) => (value ? localStorage.setItem(tokenKey, value) : localStorage.removeItem(tokenKey));
  return api;
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Создать элемент: h("div", {class: "card"}, "текст", дочерний_элемент, ...)
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === false || value === null || value === undefined) continue;
    if (key === "class") el.className = value;
    else if (key === "dataset") Object.assign(el.dataset, value);
    else if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key in el && key !== "list") el[key] = value;
    else el.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child === false || child === null || child === undefined) continue;
    el.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return el;
}

let toastTimer;
export function toast(text, kind = "") {
  let host = document.querySelector(".toast-host");
  if (!host) {
    host = h("div", { class: "toast-host", role: "status", "aria-live": "polite" });
    document.body.append(host);
  }
  host.replaceChildren(h("div", { class: `toast ${kind}` }, text));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => host.replaceChildren(), 4500);
}

// Число с запятой, как принято в русских документах: num(36.6, 1) → "36,6".
export const num = (value, digits) => Number(value).toFixed(digits).replace(".", ",");

// Русское множественное число: plural(3, "осмотр", "осмотра", "осмотров") → "осмотра".
export function plural(n, one, few, many) {
  const tens = Math.abs(n) % 100;
  const ones = tens % 10;
  if (tens > 10 && tens < 20) return many;
  if (ones === 1) return one;
  return ones >= 2 && ones <= 4 ? few : many;
}

export const fmt = {
  alcohol: (r) => `${num(r.mg_per_l, 2)} мг/л`,
  pressure: (r) => `${r.systolic}/${r.diastolic}`,
  temperature: (r) => `${num(r.celsius, 1)} °C`,
  time: (iso) => new Date(iso).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }),
  dateTime: (iso) =>
    new Date(iso).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }),
  duration: (seconds) => {
    const s = Math.max(0, Math.round(seconds));
    return s < 60 ? `${s} с` : `${Math.floor(s / 60)} мин ${String(s % 60).padStart(2, "0")} с`;
  },
};

export const STEP_TITLES = { alcohol: "Алкотест", blood_pressure: "Давление и пульс", temperature: "Температура" };
