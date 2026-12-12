(() => {
  "use strict";

  const D = JSON.parse(document.getElementById("page-data").textContent);
  const NS = "http://www.w3.org/2000/svg";
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (id) => document.getElementById(id);

  function fill(node, props, kids) {
    for (const [k, v] of Object.entries(props || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "text") node.textContent = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) node.append(kid);
    return node;
  }
  const h = (tag, props, ...kids) => fill(document.createElement(tag), props, kids);
  const s = (tag, props, ...kids) => fill(document.createElementNS(NS, tag), props, kids);
  /** Заменить содержимое; пустые места (null) пропускаются — родной replaceChildren написал бы слово «null». */
  const put = (node, ...kids) => node.replaceChildren(...kids.flat().filter((kid) => kid !== null && kid !== undefined && kid !== false));
  /** «QR-код» не рвётся на переносе строки. */
  const tidy = (text) => text.split(/(QR-[а-яё]+)/).map((part, i) => (i % 2 ? h("span", { class: "nb", text: part }) : part));

  // ------------------------------------------------------------------ снимки экранов

  const SIZE = { phone: [600, 1200], kiosk: [1024, 600], desk: [1600, 1066] };
  const DEVICE = { phone: "Телефон водителя", kiosk: "Экран терминала", desk: "Браузер компьютера" };
  const kindOf = (name) => (name.includes("-phone-") ? "phone" : name.includes("-kiosk-") ? "kiosk" : "desk");

  function shotButton(list, index, lazy) {
    const item = list[index];
    const kind = kindOf(item.shot);
    const [w, hh] = SIZE[kind];
    return h(
      "button",
      { class: `shot ${kind}`, type: "button", "aria-label": `${item.cap} — открыть крупно`, onclick: () => openViewer(list, index) },
      h(
        "span",
        { class: `frame ${kind}` },
        h("img", {
          src: `shots/${item.shot}.webp`,
          alt: `${DEVICE[kind]}: ${item.cap}`,
          width: w,
          height: hh,
          loading: lazy ? "lazy" : null,
          decoding: lazy ? "async" : null,
        }),
      ),
      h("span", { class: "cap", text: item.cap }),
    );
  }

  const viewer = $("viewer");
  const view = { list: [], at: 0, back: null };

  function paintViewer() {
    const item = view.list[view.at];
    const kind = kindOf(item.shot);
    $("viewer-img").src = `shots/${item.shot}.webp`;
    $("viewer-img").alt = `${DEVICE[kind]}: ${item.cap}`;
    $("viewer-cap").textContent = `${DEVICE[kind]} · ${item.cap} · ${view.at + 1} из ${view.list.length}`;
    $("viewer-prev").disabled = view.at === 0;
    $("viewer-next").disabled = view.at === view.list.length - 1;
  }
  function openViewer(list, index) {
    Object.assign(view, { list, at: index, back: document.activeElement });
    paintViewer();
    viewer.classList.add("open");
    document.body.style.overflow = "hidden";
    $("viewer-close").focus();
  }
  function closeViewer() {
    viewer.classList.remove("open");
    document.body.style.overflow = "";
    if (view.back && view.back.isConnected) view.back.focus();
  }
  function turnViewer(by) {
    const to = view.at + by;
    if (to < 0 || to >= view.list.length) return;
    view.at = to;
    paintViewer();
  }
  $("viewer-close").addEventListener("click", closeViewer);
  $("viewer-prev").addEventListener("click", () => turnViewer(-1));
  $("viewer-next").addEventListener("click", () => turnViewer(1));
  viewer.addEventListener("click", (event) => {
    if (event.target.classList.contains("pic")) closeViewer();
  });
  viewer.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeViewer();
    else if (event.key === "ArrowLeft") turnViewer(-1);
    else if (event.key === "ArrowRight") turnViewer(1);
    else if (event.key === "Tab") {
      // Пока экран открыт крупно, Tab ходит только по его кнопкам.
      const stops = [...viewer.querySelectorAll("button:not(:disabled)")];
      const here = stops.indexOf(document.activeElement);
      const to = (here + (event.shiftKey ? -1 : 1) + stops.length) % stops.length;
      stops[to].focus();
      event.preventDefault();
    }
  });

  // ------------------------------------------------------------------ схема участников

  const actor = Object.fromEntries(D.actors.map((a) => [a.id, a]));
  const NODES = {
    phone: { x: 20, y: 24, w: 210, h: 80 },
    kiosk: { x: 20, y: 306, w: 210, h: 80 },
    server: { x: 395, y: 150, w: 210, h: 110 },
    db: { x: 312, y: 326, w: 180, h: 60 },
    media: { x: 508, y: 326, w: 180, h: 60 },
    medic: { x: 770, y: 24, w: 210, h: 80 },
    admin: { x: 770, y: 306, w: 210, h: 80 },
    sms: { x: 315, y: 20, w: 140, h: 50, ext: true },
    sign: { x: 545, y: 20, w: 150, h: 50, ext: true },
  };
  const EDGES = [
    ["phone", "server", "M230 72 C 320 72 320 182 395 182"],
    ["kiosk", "server", "M230 346 C 320 346 320 228 395 228"],
    ["medic", "server", "M770 72 C 690 72 690 182 605 182"],
    ["admin", "server", "M770 346 C 690 346 690 228 605 228"],
    ["server", "db", "M452 260 L412 326"],
    ["server", "media", "M548 260 L588 326"],
    ["server", "sms", "M452 150 L392 70"],
    ["medic", "sign", "M770 45 L695 45"],
  ];
  const ICON = {
    phone: "M8 2h8a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z M11 18.5h2",
    kiosk: "M3 4h18v12H3z M12 16v4 M8 20h8 M7 8h4v4H7z",
    server: "M4 4h16v6H4z M4 14h16v6H4z M7.5 7h.01 M7.5 17h.01 M12 10v4",
    db: "M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3z M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6 M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
    media: "M3 5h18v14H3z M10 9l5 3-5 3z",
    medic: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 8v8 M8 12h8",
    admin: "M4 5h16v14H4z M4 10h16 M9 10v9",
  };

  const map = $("map");
  const edgeLayer = s("g");
  const nodeLayer = s("g");
  const badgeLayer = s("g");
  const tip = s("path", { class: "dot", d: "M-14 -6.5 L0 0 L-14 6.5 Z", visibility: "hidden" });
  const dot = s("circle", { class: "dot", r: 6, visibility: "hidden" });
  map.append(edgeLayer, nodeLayer, badgeLayer, tip, dot);

  const edgeKey = (a, b) => [a, b].sort().join("|");
  const edges = {};
  for (const [a, b, d] of EDGES) {
    const path = s("path", { class: "edge", d });
    edgeLayer.append(path);
    edges[edgeKey(a, b)] = { a, b, path };
  }
  const nodes = {};
  for (const [id, n] of Object.entries(NODES)) {
    const a = actor[id];
    const g = s("g", { class: n.ext ? "node ext" : "node" }, s("rect", { x: n.x, y: n.y, width: n.w, height: n.h, rx: 10 }));
    if (n.ext) {
      g.append(s("text", { class: "t", x: n.x + 12, y: n.y + 21, text: a.title }), s("text", { class: "s", x: n.x + 12, y: n.y + 38, text: a.short }));
    } else {
      const big = n.h >= 80;
      const top = n.y + (n.h - (big ? 80 : 60)) / 2;
      const tx = n.x + (big ? 54 : 46);
      g.append(
        s("path", { class: "ic", d: ICON[id], transform: `translate(${n.x + 14} ${top + (big ? 14 : 12)}) scale(${big ? 1.2 : 1})` }),
        s("text", { class: "t", x: tx, y: top + (big ? 30 : 26), text: a.title }),
        s("text", { class: "s", x: tx, y: top + (big ? 48 : 43), text: a.short }),
      );
      if (big) g.append(s("text", { class: "k", x: tx, y: top + 66, text: a.tech }));
    }
    nodeLayer.append(g);
    nodes[id] = g;
  }

  /** Путь по ребру в сторону получателя: точка на доле t (0 — отправитель, 1 — получатель). */
  function along(link, t) {
    const edge = edges[edgeKey(link[0], link[1])];
    const total = edge.path.getTotalLength();
    const forward = edge.a === link[0];
    return edge.path.getPointAtLength((forward ? t : 1 - t) * total);
  }

  const run = { links: [], timer: 0, frame: 0, now: -1, done: null };

  function stopRun() {
    clearTimeout(run.timer);
    cancelAnimationFrame(run.frame);
    dot.setAttribute("visibility", "hidden");
  }

  /** Подсветка: now — номер связи, которая идёт сейчас; -1 — показать весь шаг целиком. */
  function light(now, upto) {
    run.now = now;
    const shown = run.links.filter((_, i) => now < 0 || i <= upto);
    const live = new Set(shown.map((l) => edgeKey(l[0], l[1])));
    const current = now >= 0 ? run.links[now] : null;
    const inStep = new Set(run.links.flatMap((l) => [l[0], l[1]]));
    const hot = current ? new Set([current[0], current[1]]) : inStep;
    for (const [key, edge] of Object.entries(edges)) {
      edge.path.setAttribute("class", "edge" + (live.has(key) ? " on" : "") + (current && key === edgeKey(current[0], current[1]) ? " now" : ""));
    }
    for (const [id, g] of Object.entries(nodes)) {
      const base = NODES[id].ext ? "node ext" : "node";
      g.setAttribute("class", base + (hot.has(id) ? " on" : "") + (inStep.has(id) ? "" : " dim"));
    }
    badgeLayer.querySelectorAll(".badge").forEach((b, i) => b.setAttribute("class", i === now ? "badge now" : "badge"));
    document.querySelectorAll("#route li").forEach((li, i) => li.classList.toggle("now", i === now));
    if (current) {
      const end = along(current, 1);
      const before = along(current, 0.97);
      const angle = (Math.atan2(end.y - before.y, end.x - before.x) * 180) / Math.PI;
      tip.setAttribute("transform", `translate(${end.x} ${end.y}) rotate(${angle})`);
      tip.setAttribute("visibility", "visible");
    } else {
      tip.setAttribute("visibility", "hidden");
    }
  }

  function travel(link, ms, then) {
    const t0 = performance.now();
    dot.setAttribute("visibility", "visible");
    const tick = (time) => {
      const t = Math.min(1, (time - t0) / ms);
      const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      const p = along(link, eased);
      dot.setAttribute("cx", p.x);
      dot.setAttribute("cy", p.y);
      if (t < 1) run.frame = requestAnimationFrame(tick);
      else {
        dot.setAttribute("visibility", "hidden");
        then();
      }
    };
    run.frame = requestAnimationFrame(tick);
  }

  function showLinks(links, animate, done) {
    stopRun();
    run.links = links;
    badgeLayer.replaceChildren();
    const onEdge = {};
    links.forEach((link) => {
      const key = edgeKey(link[0], link[1]);
      onEdge[key] = (onEdge[key] || 0) + 1;
    });
    const seen = {};
    links.forEach((link, i) => {
      const key = edgeKey(link[0], link[1]);
      seen[key] = (seen[key] || 0) + 1;
      // Несколько сообщений по одной линии расставляются вдоль неё, чтобы номера не слипались.
      const edge = edges[key];
      const share = seen[key] / (onEdge[key] + 1);
      const p = edge.path.getPointAtLength(share * edge.path.getTotalLength());
      badgeLayer.append(
        s("g", { class: "badge", transform: `translate(${p.x} ${p.y})` }, s("circle", { r: 10 }), s("text", { y: 4, text: String(i + 1) })),
      );
    });
    if (!animate || calm) {
      light(-1);
      if (done) run.timer = setTimeout(done, 2600);
      return;
    }
    let i = 0;
    const next = () => {
      if (i >= links.length) {
        light(-1);
        if (done) run.timer = setTimeout(done, 1500);
        return;
      }
      light(i, i);
      travel(links[i], 850, () => {
        i += 1;
        run.timer = setTimeout(next, 220);
      });
    };
    next();
  }

  // ------------------------------------------------------------------ путь осмотра

  const state = { scenario: 0, at: 0, playing: false };
  const tabs = $("tabs");
  const rail = $("rail");
  const body = h("div", { id: "ex-body" });
  const prev = h("button", { class: "btn", type: "button", text: "← Назад", onclick: () => go(state.at - 1, true) });
  const next = h("button", { class: "btn", type: "button", text: "Дальше →", onclick: () => go(state.at + 1, true) });
  const play = h("button", { class: "btn primary", type: "button", onclick: () => setPlaying(!state.playing) });
  const count = h("span", { class: "count" });
  $("explain").append(body, h("div", { class: "controls" }, prev, next, play, count));

  const steps = () => D.scenarios[state.scenario].steps;

  function setPlaying(on) {
    state.playing = on;
    play.textContent = on ? "❚❚ Остановить" : "▶ Показать по порядку";
    play.setAttribute("aria-pressed", String(on));
    if (on) {
      if (state.at === steps().length - 1) state.at = 0;
      paintStep(true);
    } else {
      stopRun();
      light(-1);
    }
  }

  function go(to, animate) {
    if (to < 0 || to >= steps().length) return;
    if (state.playing) {
      state.playing = false;
      play.textContent = "▶ Показать по порядку";
      play.setAttribute("aria-pressed", "false");
    }
    state.at = to;
    paintStep(animate);
  }

  function pickScenario(index) {
    state.scenario = index;
    state.at = 0;
    state.playing = false;
    play.textContent = "▶ Показать по порядку";
    play.setAttribute("aria-pressed", "false");
    tabs.querySelectorAll("button").forEach((b, i) => {
      b.setAttribute("aria-selected", String(i === index));
      b.tabIndex = i === index ? 0 : -1;
    });
    $("branch-lead").textContent = D.scenarios[index].lead;
    put(
      rail,
      steps().map((step, i) =>
        h(
          "li",
          {},
          h(
            "button",
            { type: "button", onclick: () => go(i, true) },
            h("span", { class: "n", text: String(i + 1).padStart(2, "0") }),
            h("span", {}, tidy(step.title), h("span", { class: "who", text: actor[step.actor].title })),
          ),
        ),
      ),
    );
    paintStep(false);
  }

  function chips(label, list) {
    if (!list || !list.length) return [];
    return [h("dt", { text: label }), h("dd", {}, ...list.map((text) => h("span", { class: "chip", text })))];
  }

  function paintStep(animate) {
    const all = steps();
    const step = all[state.at];

    rail.querySelectorAll("button").forEach((b, i) => {
      if (i === state.at) {
        b.setAttribute("aria-current", "step");
        if (rail.scrollWidth > rail.clientWidth) rail.scrollTo({ left: b.offsetLeft - 16, behavior: calm ? "auto" : "smooth" });
      } else b.removeAttribute("aria-current");
    });

    // состояние осмотра
    const main = D.states.filter((st) => !st.side || st.id === step.state);
    const here = main.findIndex((st) => st.id === step.state);
    put(
      $("states"),
      h("span", { class: "lbl", text: "Осмотр:" }),
      here < 0 ? [h("span", { class: "st on", text: "ещё не начат" }), h("span", { class: "arrow", text: "→" })] : [],
      main.flatMap((st, i) => [
        i > 0 ? h("span", { class: "arrow", text: "→" }) : null,
        h("span", { class: "st" + (i === here ? " on" : here >= 0 && i < here ? " done" : ""), title: st.who, text: st.title }),
      ]),
    );

    // что происходит
    put(
      body,
      h("div", { class: "stepno", text: `Шаг ${state.at + 1} из ${all.length} · ${actor[step.actor].title}` }),
      h("h3", {}, tidy(step.title)),
      h("p", { text: step.text }),
      h(
        "ol",
        { class: "route", id: "route", "aria-label": "Что куда передаётся" },
        ...step.links.map((link, i) =>
          h(
            "li",
            {},
            h(
              "button",
              { type: "button", onclick: () => replay(i), onmouseenter: () => peek(i), onmouseleave: () => peek(-1) },
              h("span", { class: "i", text: String(i + 1) }),
              h("span", {}, h("b", { text: `${actor[link[0]].title} → ${actor[link[1]].title}` }), " ", h("span", { class: "what", text: link[2] })),
            ),
          ),
        ),
      ),
      h("dl", { class: "tech" }, ...chips("Запросы", step.calls), ...chips("Модули", step.modules), ...chips("Таблицы базы", step.tables)),
    );
    prev.disabled = state.at === 0;
    next.disabled = state.at === all.length - 1;
    count.textContent = `${state.at + 1} / ${all.length}`;

    // экраны
    const list = step.screens;
    const scene = step.photo ? D.scenes.find((sc) => sc[0] === step.photo) : null;
    put(
      $("shots"),
      scene
        ? h(
            "figure",
            { class: "scene" },
            h("img", { src: `scenes/${scene[0]}.jpg`, alt: scene[1], width: 1280, height: 854 }),
            h("figcaption", { text: `${scene[1]}. Иллюстрация сгенерирована.` }),
          )
        : null,
      list.map((_, i) => shotButton(list, i, false)),
    );

    showLinks(
      step.links,
      animate,
      state.playing
        ? () => {
            if (state.at < all.length - 1) {
              state.at += 1;
              paintStep(true);
            } else setPlaying(false);
          }
        : null,
    );
  }

  /** Наведение на строку маршрута: показать на схеме только это сообщение. */
  function peek(i) {
    if (state.playing) return;
    stopRun();
    if (i < 0) light(-1);
    else light(i, run.links.length);
  }
  function replay(i) {
    if (state.playing) setPlaying(false);
    stopRun();
    light(i, run.links.length);
    if (!calm) travel(run.links[i], 850, () => {});
  }

  D.scenarios.forEach((scenario, i) => {
    tabs.append(h("button", { class: "tab", type: "button", role: "tab", "aria-selected": "false", text: scenario.title, onclick: () => pickScenario(i) }));
  });
  tabs.addEventListener("keydown", (event) => {
    const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!by) return;
    const to = (state.scenario + by + D.scenarios.length) % D.scenarios.length;
    pickScenario(to);
    tabs.children[to].focus();
    event.preventDefault();
  });
  rail.addEventListener("keydown", (event) => {
    const by = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
    if (!by) return;
    const to = state.at + by;
    if (to < 0 || to >= steps().length) return;
    go(to, true);
    rail.querySelectorAll("button")[to].focus();
    event.preventDefault();
  });
  play.textContent = "▶ Показать по порядку";
  play.setAttribute("aria-pressed", "false");
  pickScenario(0);

  // ------------------------------------------------------------------ остальные разделы

  $("facts").append(...D.facts.map(([big, small]) => h("div", { class: "fact" }, h("b", { text: big }), h("span", { text: small }))));

  $("life-grid").append(
    ...D.scenes.map(([id, cap]) =>
      h("figure", {}, h("img", { src: `scenes/${id}.jpg`, alt: cap, width: 1280, height: 854, loading: "lazy", decoding: "async" }), h("figcaption", { text: cap })),
    ),
  );

  $("faults")
    .querySelector("tbody")
    .append(...D.faults.map(([what, then]) => h("tr", {}, h("td", { class: "if", text: what }), h("td", { text: then }))));

  $("gallery").append(
    ...D.screens.map((group) => {
      const list = group.items.map(([shot, cap]) => ({ shot, cap }));
      const kind = kindOf(list[0].shot);
      return h(
        "div",
        { class: "gal" },
        h("h3", { text: `${group.title} · ${list.length}` }),
        h("p", { class: "tech-line", text: group.tech }),
        h("div", { class: `grid ${kind}` }, ...list.map((_, i) => shotButton(list, i, true))),
      );
    }),
  );

  $("modules-sum").textContent = D.modulesSum;
  $("modules-list").append(
    ...D.modules.map((group) =>
      h(
        "div",
        { class: "mod" },
        h("div", { class: "mod-head" }, h("h3", { text: group.title }), h("span", { class: "sum", text: group.sum })),
        h("p", { class: "tech-line", text: group.tech }),
        h("p", { class: "lead", text: group.lead }),
        h(
          "div",
          { class: "tablewrap" },
          h(
            "table",
            {},
            h("thead", {}, h("tr", {}, h("th", { text: "Файл" }), h("th", { text: "За что отвечает" }), h("th", { style: "text-align:right", text: "Строк" }))),
            h("tbody", {}, ...group.items.map((item) => h("tr", {}, h("td", { class: "path", text: item.path }), h("td", { text: item.text }), h("td", { class: "num", text: item.lines })))),
          ),
        ),
      ),
    ),
  );

  $("data-table")
    .querySelector("tbody")
    .append(...D.data.map((row) => h("tr", {}, ...row.map((text, i) => h("td", { class: i === 0 ? "if" : null, text })))));

  $("when").textContent = D.proof.when;
  $("tiles").append(...D.proof.tiles.map(([big, small, kind]) => h("div", { class: kind ? `tile ${kind}` : "tile" }, h("b", { text: big }), h("span", { text: small }))));
  $("tests")
    .querySelector("tbody")
    .append(...D.proof.files.map(([file, text, result]) => h("tr", {}, h("td", { class: "path", text: file }), h("td", { text }), h("td", { class: "num", text: result }))));
  $("stages").append(...D.proof.stages.map((text) => h("li", {}, text, " ", h("span", { class: "ok-mark", text: "✓" }))));
  $("notchecked").append(...D.notChecked.map((text) => h("li", { text })));
  $("howto").textContent = D.proof.howto;

  // ------------------------------------------------------------------ скорость и надёжность

  const R = D.reliability;
  const rows = (id) => $(id).querySelector("tbody");
  $("rel-lead").textContent = R.lead;
  $("rel-when").textContent = R.when;
  $("rel-note").textContent = R.note;
  $("rel-tiles").append(...R.tiles.map(([big, small, kind]) => h("div", { class: kind ? `tile ${kind}` : "tile" }, h("b", { text: big }), h("span", { text: small }))));
  rows("rel-time").append(...R.time.map(([what, value]) => h("tr", {}, h("td", { text: what }), h("td", { class: "num", text: value }))));
  $("rel-time-note").textContent = R.timeNote;
  $("rel-shift-title").textContent = R.shiftTitle;
  $("rel-shift").append(...R.shift.map((text) => h("li", { text })));
  $("rel-queue-title").textContent = R.queueTitle;
  $("rel-queue-lead").textContent = R.queueLead;
  rows("rel-queue").append(...R.queue.map(([when, count]) => h("tr", {}, h("td", { text: when }), h("td", { class: "big", text: count }))));
  $("rel-queue-notes").append(...R.queueNotes.map((text) => h("li", { text })));
  rows("rel-safety").append(...R.safety.map(([name, text]) => h("tr", {}, h("td", { class: "if", text: name }), h("td", { text }))));
  rows("rel-faults").append(...R.faults.map(([what, then, measured]) => h("tr", {}, h("td", { class: "if", text: what }), h("td", { text: then }), h("td", { class: "measured", text: measured }))));
  $("rel-shot").append(shotButton([R.shot], 0, true));
  rows("rel-actions").append(...R.actions.map(([name, text]) => h("tr", {}, h("td", { class: "if", text: name }), h("td", { text }))));
  $("rel-actions-note").textContent = R.actionsNote;
  $("rel-remote-how").append(...R.remoteHow.map((text) => h("li", { text })));
  $("rel-limits").append(...R.limits.map((text) => h("li", { text })));
  $("rel-howto").textContent = R.howto;

  // ------------------------------------------------------------------ навигация

  const links = [...document.querySelectorAll("#nav a")];
  const spy = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        links.forEach((a) => a.classList.toggle("on", a.getAttribute("href") === `#${entry.target.id}`));
      }
    },
    { rootMargin: "-45% 0px -50% 0px" },
  );
  document.querySelectorAll("main section[id]").forEach((section) => spy.observe(section));
})();
