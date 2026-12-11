"""Листы альбома о программе: схема, путь осмотра, экраны, модули, данные, надёжность, проверки.

Подключается из docs/prototype/build.py. Слова и числа — те же, что на странице
«Как работает программа» (content.py, assemble.py): два места показа, один источник.
Снимки экранов для PDF переводятся в JPEG (out/album-shots): так файл в несколько раз меньше.
"""

from __future__ import annotations

import html
from pathlib import Path

import assemble
import content

HERE = Path(__file__).resolve().parent
REL = "../soft"  # от docs/prototype/out/prototype.html
SHOTS = "album-shots"  # там же, рядом с prototype.html

INK, MUTED, RULE, TEAL, BAND = "#111", "#555", "#b9c1c5", "#0d7682", "#f1f5f4"

CSS = """
/* программа */
.sw2 { display: grid; grid-template-columns: 170mm 1fr; gap: 0 5mm; align-items: start; }
.sw-lead { font-size: 8.6pt; color: #333; margin: -1.4mm 0 2.2mm; max-width: 235mm; }
.sw-legend { columns: 2; column-gap: 5mm; font-size: 8.4pt; line-height: 1.34; margin: 2.4mm 0 0; padding: 0; list-style: none; counter-reset: sw; }
.sw-legend li { break-inside: avoid; margin-bottom: 1.7mm; padding-left: 5.6mm; position: relative; counter-increment: sw; }
.sw-legend li::before { content: counter(sw); position: absolute; left: 0; top: 0.1mm; width: 4mm; height: 4mm; border: 0.3mm solid #0d7682;
  border-radius: 50%; font-size: 6.6pt; font-weight: 700; color: #0d7682; display: flex; align-items: center; justify-content: center; }
.sw-states { margin-top: 2.4mm; font-size: 8.2pt; display: flex; flex-wrap: wrap; align-items: center; gap: 1mm 1.2mm; }
.sw-states span { border: 0.2mm solid #9aa3aa; border-radius: 3mm; padding: 0 1.8mm; white-space: nowrap; }
.sw-states i { font-style: normal; color: #777; }
.sw-states .side { border-style: dashed; color: #555; }
.sw-life { display: grid; grid-template-columns: 1fr 1fr; gap: 2.2mm 2.5mm; }
.sw-life figure { margin: 0; }
.sw-life img { display: block; width: 100%; aspect-ratio: 3 / 2; object-fit: cover; border: 0.2mm solid #9aa3aa; }
.sw-life figcaption { font-size: 7.6pt; line-height: 1.28; margin-top: 0.8mm; }
.sw-main { font-size: 8.6pt; line-height: 1.36; margin-top: 2.4mm; }
.sw-main li { margin-bottom: 1.5mm; }
.sw-gen { font-size: 6.9pt; color: #555; margin-top: 1.2mm; }
.sw-br { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5mm; margin-top: 2.5mm; font-size: 7.6pt; line-height: 1.3; }
.sw-br > div { border-top: 0.5mm solid #111; padding-top: 1.2mm; }
.sw-br h3 { font-size: 9pt; margin-bottom: 0.6mm; }
.sw-br p { color: #444; margin-bottom: 1mm; }
.sw-br ol { padding-left: 3.8mm; }
.sw-shots { display: grid; gap: 2.4mm 3mm; align-items: start; }
.sw-shots figure { margin: 0; }
.sw-shots img { display: block; width: 100%; }
.sw-shots figcaption { font-size: 6.9pt; line-height: 1.24; margin-top: 0.9mm; color: #222; }
.sw-phone img { border: 0.9mm solid #101b20; border-radius: 2.8mm; }
.sw-kiosk img { border: 0.8mm solid #101b20; border-radius: 1.2mm; }
.sw-desk img { border: 0.25mm solid #59636a; border-top-width: 1.5mm; border-radius: 0.8mm; }
.sw-h { display: flex; align-items: baseline; gap: 3mm; margin: 2.6mm 0 1.4mm; }
.sw-h:first-of-type { margin-top: 0; }
.sw-h h3 { margin: 0; }
.sw-h span { font-size: 7.6pt; color: #555; }
.sw-text { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6mm; font-size: 8pt; line-height: 1.34; margin-top: 3mm; }
.sw-text > div { border-top: 0.5mm solid #111; padding-top: 1.2mm; }
.sw-cell { font-size: 7.6pt; line-height: 1.32; border: 0.2mm dashed #9aa3aa; border-radius: 1.2mm; padding: 2mm 2.4mm; align-self: stretch; }
.sw-med { display: grid; grid-template-columns: 148mm 1fr; gap: 3mm 4mm; align-items: start; }
.sw-mod td { padding: 0.95mm 1.6mm; font-size: 7.9pt; line-height: 1.3; }
.sw-mod td.f { font-family: "DejaVu Sans Mono", monospace; font-size: 7pt; white-space: nowrap; }
.sw-mod td.n { text-align: right; font-family: "DejaVu Sans Mono", monospace; font-size: 7pt; white-space: nowrap; color: #444; }
.sw-mod .grp td { font-weight: 700; font-size: 8.6pt; padding-top: 2.2mm; border-bottom: 0.35mm solid #111; }
.sw-mod .grp span { font-weight: 400; font-size: 7.5pt; color: #444; }
.sw-big td { padding: 0.95mm 1.6mm; font-size: 8.3pt; }
.sw-big td.f, .sw-big td.n { font-size: 7.4pt; }
.sw-data td { padding: 1.05mm 1.6mm; font-size: 8.2pt; line-height: 1.3; }
.sw-tiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; margin-bottom: 3mm; }
.sw-tiles div { border: 0.25mm solid #111; border-left: 1.2mm solid #1c7c54; border-radius: 1mm; padding: 1.6mm 2.4mm; }
.sw-tiles div.skip { border-left-color: #b98a15; }
.sw-tiles b { display: block; font-size: 17pt; line-height: 1.1; }
.sw-tiles span { font-size: 7.7pt; color: #333; }
.sw-proof { display: grid; grid-template-columns: 1fr 102mm; gap: 6mm; align-items: start; }
.sw-proof h3 { margin-top: 2.6mm; }
.sw-proof h3:first-child { margin-top: 0; }
.sw-proof ol, .sw-proof ul { font-size: 7.9pt; line-height: 1.32; }
.sw-proof li { margin-bottom: 0.7mm; }
.sw-proof pre { white-space: pre; font-size: 7.1pt; }
.sw-ok { color: #1c7c54; font-weight: 700; }
.sw-when { font-family: "DejaVu Sans Mono", monospace; font-size: 7pt; color: #444; margin: -1mm 0 2.6mm; }
.sw-rel { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6mm; align-items: start; }
.sw-rel > div { border-top: 0.5mm solid #111; padding-top: 1.4mm; }
.sw-rel ul { font-size: 8.2pt; line-height: 1.34; padding-left: 4.2mm; margin: 0; }
.sw-rel li { margin-bottom: 1mm; }
.sw-rel p { font-size: 7.8pt; line-height: 1.32; color: #444; margin: 1.6mm 0; }
.sw-rel td { padding: 1.3mm 1.6mm 1.3mm 0; font-size: 8.4pt; }
.sw-rel td.n { text-align: right; padding-right: 0; font-family: "DejaVu Sans Mono", monospace; font-size: 8pt; white-space: nowrap; }
.sw-rel td.big { text-align: right; padding-right: 0; font-size: 11pt; font-weight: 700; }
.sw-safe { display: grid; grid-template-columns: repeat(5, 1fr); gap: 4mm; font-size: 7.8pt; line-height: 1.32; }
.sw-safe div { border-top: 0.3mm solid #0d7682; padding-top: 1.2mm; }
.sw-safe b { display: block; font-size: 8.2pt; margin-bottom: 0.6mm; }
.sw-faults td { padding: 1.3mm 1.6mm; font-size: 8.3pt; line-height: 1.3; }
.sw-faults td:last-child { font-weight: 600; }
.sw-limits { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1.6mm 8mm; font-size: 7.9pt; line-height: 1.32; padding-left: 4.2mm; margin: 0; }
.sw-remote pre { white-space: pre-wrap; font-size: 7.2pt; }
.sw-remote { display: grid; grid-template-columns: 158mm 1fr; gap: 6mm; align-items: start; }
.sw-remote td { padding: 1.2mm 1.6mm 1.2mm 0; font-size: 8.2pt; line-height: 1.3; }
.sw-remote ul { font-size: 8.2pt; line-height: 1.34; padding-left: 4.2mm; margin: 0; }
.sw-remote li { margin-bottom: 1mm; }
.sw-remote p { font-size: 7.8pt; line-height: 1.32; color: #444; margin: 1.6mm 0 0; }
.sw-remote p.note { color: #111; }
"""


def esc(value: object) -> str:
    return html.escape(str(value), quote=True)


def prepare(out: Path) -> None:
    """Снимки экранов → JPEG для PDF. WebP в PDF хранится без сжатия с потерями и раздувает файл."""
    from PIL import Image

    target = out / SHOTS
    target.mkdir(parents=True, exist_ok=True)
    for source in sorted((HERE / "shots").glob("*.webp")):
        copy = target / f"{source.stem}.jpg"
        if copy.exists() and copy.stat().st_mtime >= source.stat().st_mtime:
            continue
        with Image.open(source) as image:
            image.convert("RGB").save(copy, "JPEG", quality=86, optimize=True)


def wrap(text: str, width: int) -> list[str]:
    lines, line = [], ""
    for word in text.split():
        if line and len(line) + 1 + len(word) > width:
            lines.append(line)
            line = word
        else:
            line = f"{line} {word}".strip()
    return [*lines, line] if line else lines


def svg(width: float, height: float, parts: list[str], label: str) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width}mm" height="{height}mm" '
        f'font-family="Inter, DejaVu Sans, sans-serif" role="img" aria-label="{esc(label)}">'
        + "".join(parts)
        + "</svg>"
    )


def text(x, y, s, size=2.3, weight=400, anchor="start", fill=INK, halo="") -> str:
    extra = f' stroke="{halo}" stroke-width="0.9" stroke-linejoin="round" paint-order="stroke"' if halo else ""
    return f'<text x="{x:.2f}" y="{y:.2f}" font-size="{size}" font-weight="{weight}" text-anchor="{anchor}" fill="{fill}"{extra}>{esc(s)}</text>'


def arrow(x1: float, y: float, x2: float, color: str = TEAL) -> str:
    way = 1 if x2 > x1 else -1
    tip = f"{x2:.2f},{y:.2f} {x2 - way * 2.1:.2f},{y - 0.9:.2f} {x2 - way * 2.1:.2f},{y + 0.9:.2f}"
    return (
        f'<line x1="{x1:.2f}" y1="{y:.2f}" x2="{x2 - way * 1.6:.2f}" y2="{y:.2f}" stroke="{color}" stroke-width="0.4"/>'
        f'<polygon points="{tip}" fill="{color}"/><circle cx="{x1:.2f}" cy="{y:.2f}" r="0.55" fill="{color}"/>'
    )


# ------------------------------------------------------------------ лист: общая схема

MAP_NODES = {
    "phone": (2, 4, 40, 17),
    "kiosk": (2, 66, 40, 17),
    "server": (64, 31, 42, 26),
    "db": (50, 72, 32, 13),
    "media": (88, 72, 32, 13),
    "medic": (126, 4, 40, 17),
    "admin": (126, 66, 40, 17),
    "sms": (48, 3, 27, 11),
    "sign": (93, 3, 27, 11),
}
MAP_EDGES = [
    ("M42 14 C54 14 54 40 64 40", (53.75, 27)),
    ("M42 74 C54 74 54 48 64 48", (53.75, 61)),
    ("M126 16 C114 16 114 40 106 40", (114.5, 28)),
    ("M126 74 C114 74 114 48 106 48", (114.5, 61)),
    ("M76 57 L68 72", (72, 64.5)),
    ("M94 57 L102 72", (98, 64.5)),
    ("M76 31 L66 14", (71, 22.5)),
    ("M126 8.5 L120 8.5", (123, 8.5)),
]
MAP_LEGEND = [
    "<b>Телефон — сервер.</b> HTTPS. Телефон отправляет действия водителя и ждёт перемен долгим запросом, до 25 секунд.",
    "<b>Терминал — сервер.</b> HTTPS, соединение всегда открывает терминал: раз в 15 секунд «я на связи», "
    "долгий запрос за командами, результаты измерений, видео.",
    "<b>Медработник — сервер.</b> Вход по логину и паролю. Очередь и открытая карточка обновляются сами.",
    "<b>Администратор — сервер.</b> Журнал и выгрузка, сотрудники, терминалы, пользователи.",
    "<b>Сервер — база данных.</b> Всё состояние осмотра — в базе; процессы сервера у себя ничего не хранят.",
    "<b>Сервер — хранилище файлов.</b> Видео и фото. Медработнику — по ссылке, которая действует 15 минут.",
    "<b>Сервер — SMS-шлюз.</b> Код для входа водителя.",
    "<b>Медработник — подпись.</b> Заключение подписывается в его браузере; сервер подпись проверяет.",
]
MAIN_RULES = [
    "Телефон и терминал не связаны напрямую: оба обращаются только к серверу.",
    "Терминал не принимает входящих соединений — рассчитан на работу за роутером и через модем 4G.",
    "Программа не решает за медработника: она подсвечивает отклонения, решение и подпись — за человеком.",
    "Сервер сам проверяет подпись заключения. Подпись, которую он не проверил, не записывается.",
    "Видео и фото хранятся 30 суток и удаляются автоматически; сведения о файле и его хеш остаются.",
]


def scheme() -> str:
    actors = {a["id"]: a for a in content.ACTORS}
    parts = [f'<path d="{d}" fill="none" stroke="{TEAL}" stroke-width="0.5"/>' for d, _ in MAP_EDGES]
    for key, (x, y, w, h) in MAP_NODES.items():
        a = actors[key]
        ext = key in ("sms", "sign")
        main = key == "server"
        dash = ' stroke-dasharray="1.4 1"' if ext else ""
        parts.append(
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="1.6" fill="{"#e3f1f2" if main else "#fff"}" '
            f'stroke="{TEAL if main else INK}" stroke-width="{0.6 if main else 0.3}"{dash}/>'
        )
        top = y + (h - (9.5 if h < 15 else 13.5)) / 2
        parts.append(text(x + 2.4, top + 3.6, a["title"], size=3.0 if main else 2.7, weight=700))
        parts.append(text(x + 2.4, top + 7.4, a["short"], size=2.05, fill="#333"))
        if h >= 15:
            parts.append(
                f'<text x="{x + 2.4}" y="{top + 11.2}" font-size="1.95" font-family="DejaVu Sans Mono, monospace" '
                f'fill="{MUTED}">{esc(a["tech"])}</text>'
            )
    for n, (_, (cx, cy)) in enumerate(MAP_EDGES, 1):
        parts.append(f'<circle cx="{cx}" cy="{cy}" r="2.2" fill="#fff" stroke="{TEAL}" stroke-width="0.35"/>')
        parts.append(text(cx, cy + 0.85, n, size=2.4, weight=700, anchor="middle", fill=TEAL))
    return svg(
        168,
        87,
        parts,
        "Схема: телефон, терминал, медработник и администратор обращаются к серверу; сервер хранит данные в базе и хранилище",
    )


def sheet_scheme() -> tuple[str, str]:
    legend = "".join(f"<li>{row}</li>" for row in MAP_LEGEND)
    chips = []
    for state in content.STATES:
        side = ' class="side"' if state.get("side") else ""
        chips.append(f"<span{side}>{esc(state['title'])}</span>")
    states = "<i>→</i>".join(chips)
    life = "".join(
        f'<figure><img src="{REL}/scenes/{key}.jpg" alt=""><figcaption><b>{n}.</b> {esc(cap)}</figcaption></figure>'
        for n, (key, cap) in enumerate(content.SCENES, 1)
    )
    rules = "".join(f"<li>{esc(rule)}</li>" for rule in MAIN_RULES)
    return (
        "Программа: общая схема",
        f"""
<h2>Программа: кто участвует и что куда передаётся</h2>
<div class="sw2">
  <div>
    {scheme()}
    <ol class="sw-legend">{legend}</ol>
    <div class="sw-states"><b>Состояния осмотра:</b> {states}<i>·</i>
      <span class="side">отменён</span><span class="side">брошен: 10 минут без движения</span></div>
  </div>
  <div>
    <div class="sw-life">{life}</div>
    <p class="sw-gen">Фотографии сгенерированы для показа: людей на них не существует, экраны на снимках — копии
    настоящих экранов программы.</p>
    <h3 style="margin-top:2.6mm">Главное</h3>
    <ul class="sw-main">{rules}</ul>
  </div>
</div>""",
    )


# ------------------------------------------------------------------ листы: путь осмотра

LANE = {
    "phone": "Телефон водителя",
    "kiosk": "Терминал",
    "server": "Сервер",
    "db": "База данных",
    "media": "Хранилище",
    "medic": "Медработник",
    "admin": "Администратор",
}
OUTSIDE = {"sms": "SMS-шлюз", "sign": "подпись УКЭП"}


def sequence(steps: list[dict], first: int, lanes: dict[str, float], width: float, row: float, chars: int) -> str:
    """Кто кому что передаёт: дорожка на участника, строка на сообщение, шаги — полосами."""
    states = {s["id"]: s["title"] for s in content.STATES}
    head = 11.0
    height = head + sum(len(step["links"]) for step in steps) * row + 0.6
    parts: list[str] = []
    bands: list[str] = []
    y = head
    state = None
    for i, step in enumerate(steps):
        tall = len(step["links"]) * row
        shade = BAND if i % 2 == 0 else "#fff"
        bands.append(f'<rect x="0" y="{y:.2f}" width="{width}" height="{tall:.2f}" fill="{shade}"/>')
        bands.append(f'<line x1="0" y1="{y:.2f}" x2="{width}" y2="{y:.2f}" stroke="{RULE}" stroke-width="0.2"/>')
        parts.append(f'<circle cx="3.6" cy="{y + 3.5:.2f}" r="2.6" fill="#fff" stroke="{INK}" stroke-width="0.35"/>')
        parts.append(text(3.6, y + 4.4, first + i, size=2.6, weight=700, anchor="middle"))
        title = wrap(step["title"], chars)
        for n, line in enumerate(title):
            parts.append(text(8.0, y + 4.3 + n * 2.9, line, size=2.35, weight=700))
        if step["state"] and step["state"] != state:
            parts.append(
                text(8.0, y + 4.3 + len(title) * 2.9, f"осмотр: «{states[step['state']]}»", size=2.0, fill=TEAL)
            )
        state = step["state"] or state
        for n, (a, b, label) in enumerate(step["links"]):
            ay = y + n * row + row - 1.3
            x1 = lanes[a]
            if b in lanes:
                x2 = lanes[b]
            else:  # наружу: короткая стрелка к подписи «куда»
                x2 = x1 + max(15, len(label) * 1.2 + 3)
                tag = OUTSIDE[b]
                tag_w = len(tag) * 1.28 + 3
                parts.append(
                    f'<rect x="{x2:.2f}" y="{ay - 2:.2f}" width="{tag_w:.2f}" height="4" rx="0.8" fill="#fff" '
                    f'stroke="{INK}" stroke-width="0.25" stroke-dasharray="1.2 0.8"/>'
                )
                parts.append(text(x2 + 1.5, ay + 0.8, tag, size=2.05))
            parts.append(arrow(x1, ay, x2))
            parts.append(text((x1 + x2) / 2, ay - 1.15, label, size=2.1, anchor="middle", halo=shade))
        y += tall
    bands.append(f'<line x1="0" y1="{y:.2f}" x2="{width}" y2="{y:.2f}" stroke="{RULE}" stroke-width="0.2"/>')
    heads = []
    for key, cx in lanes.items():
        heads.append(
            f'<line x1="{cx}" y1="8" x2="{cx}" y2="{y:.2f}" stroke="#8d979c" stroke-width="0.22" stroke-dasharray="0.9 0.9"/>'
        )
        w = max(len(LANE[key]) * 1.45 + 4, 20)
        heads.append(
            f'<rect x="{cx - w / 2:.2f}" y="0.3" width="{w:.2f}" height="7.4" rx="1.2" fill="{"#e3f1f2" if key == "server" else "#fff"}" '
            f'stroke="{TEAL if key == "server" else INK}" stroke-width="{0.5 if key == "server" else 0.3}"/>'
        )
        heads.append(text(cx, 5.0, LANE[key], size=2.5, weight=700, anchor="middle"))
    return svg(width, height, bands + heads + parts, "Последовательность сообщений между участниками по шагам осмотра")


def sheet_path_1() -> tuple[str, str]:
    steps = content.STEPS[:8]
    lanes = {"phone": 92, "kiosk": 138, "server": 190, "db": 240}
    return (
        "Программа: путь осмотра, шаги 1–8",
        f"""
<h2>Путь одного осмотра: от QR-кода до последнего измерения (шаги 1–8)</h2>
{sequence(steps, 1, lanes, 269, 5.0, 40)}
<p class="sw-gen">Строка — одно сообщение, сверху вниз по времени. Запросы, модули и таблицы каждого шага — на странице
«Как работает программа» (<code>docs/prototype/soft/assemble.py</code>).</p>""",
    )


def sheet_path_2() -> tuple[str, str]:
    steps = content.STEPS[8:]
    lanes = {"phone": 78, "kiosk": 108, "server": 142, "db": 172, "media": 196, "medic": 226, "admin": 256}
    branches = "".join(
        f"<div><h3>{esc(b['title'])}</h3><p>{esc(b['lead'])}</p><ol>"
        + "".join(f"<li>{esc(step['title'])}</li>" for step in b["steps"])
        + "</ol></div>"
        for b in content.BRANCHES
    )
    return (
        "Программа: путь осмотра, шаги 9–14 и ветки",
        f"""
<h2>Путь одного осмотра: видео, решение медработника, итог (шаги 9–14) и ветки</h2>
{sequence(steps, 9, lanes, 269, 5.0, 36)}
<div class="sw-br">{branches}</div>""",
    )


# ------------------------------------------------------------------ листы: экраны


def shots(items: list[tuple[str, str]], kind: str, cols: int, extra: str = "") -> str:
    figures = "".join(
        f'<figure><img src="{SHOTS}/{name}.jpg" alt=""><figcaption>{esc(cap)}</figcaption></figure>'
        for name, cap in items
    )
    return f'<div class="sw-shots sw-{kind}" style="grid-template-columns:repeat({cols},1fr)">{figures}{extra}</div>'


def screens(group: str) -> list[tuple[str, str]]:
    return [tuple(row) for row in next(g for g in content.SCREENS if g["id"] == group)["items"]]


def sheet_phone() -> tuple[str, str]:
    return (
        "Программа: телефон водителя",
        f"""
<h2>Экраны программы: телефон водителя</h2>
<p class="sw-lead">Страница <code>/m</code> в браузере телефона — ставить ничего не нужно. Снимки сделаны с работающей программы
на стенде; фамилии, номера и показатели — демонстрационные.</p>
{shots(screens("phone"), "phone", 9)}
<div class="sw-text">
  <div><b>Телефон — пульт осмотра.</b> Водитель сам запускает каждое измерение, а приложение ведёт его по шагам и
  показывает то же, что экран терминала.</div>
  <div><b>Вход один раз.</b> Номер заранее заводит работодатель, код приходит в SMS, вход запоминается на 90 дней.
  Дальше достаточно навести камеру на QR-код.</div>
  <div><b>Итог сразу.</b> Решение медработника, показатели и номер заключения приходят на этот же экран; здесь же
  работник подтверждает, что ознакомлен.</div>
</div>""",
    )


def sheet_kiosk() -> tuple[str, str]:
    admin = [row for row in screens("admin") if row[0] in ("e-admin-today", "e-admin-journal", "e-admin-devices")]
    cell = """<div class="sw-cell"><b>Экран ничего не решает.</b> Это локальная страница в режиме киоска: она рисует
    то, что велел агент терминала, — QR-код, текущий шаг, сообщение. Если терминал неисправен, вместо QR на экране
    причина.</div>"""
    return (
        "Программа: терминал и кабинет администратора",
        f"""
<h2>Экраны программы: терминал и кабинет администратора</h2>
<div class="sw-h"><h3>Экран терминала</h3><span>7 дюймов, 1024×600</span></div>
{shots(screens("kiosk"), "kiosk", 5, cell)}
<div class="sw-h"><h3>Кабинет администратора</h3><span>страница <code>/admin</code> в браузере компьютера; ещё три раздела —
сотрудники с фото, пользователи, организации — на странице «Как работает программа»</span></div>
{shots(admin, "desk", 3)}""",
    )


def sheet_medic() -> tuple[str, str]:
    cap = dict(screens("medic"))

    def pick(*names: str) -> list[tuple[str, str]]:
        return [(name, cap[name]) for name in names]

    return (
        "Программа: рабочее место медработника",
        f"""
<h2>Экраны программы: рабочее место медработника</h2>
<div class="sw-med">
  {shots(pick("a11-medic-card"), "desk", 1)}
  {shots(pick("a10-medic-queue", "b03-medic-card", "b04-medic-refuse", "a12-medic-done"), "desk", 2)}
</div>
<div style="margin-top:3mm">
{shots(pick("c05-medic-card", "c06-medic-norms", "c07-medic-norms-live", "d02-medic-card"), "desk", 4)}
</div>
<p class="sw-gen" style="margin-top:2mm">Страница <code>/medic</code> в браузере компьютера. Слева вверху — карточка осмотра: фото из
карточки работника рядом с кадрами с камеры терминала, видео, показатели с нормами, кнопки решения. Люди на кадрах
сгенерированы: вместо камеры терминалы стенда показывают ролик из таких фотографий.</p>""",
    )


# ------------------------------------------------------------------ листы: модули, данные, проверки


def module_rows(groups: list[dict]) -> str:
    rows = []
    for group in groups:
        rows.append(
            f'<tr class="grp"><td colspan="3">{esc(group["title"])} <span>· {esc(group["tech"])} · {esc(group["sum"])}</span></td></tr>'
        )
        rows += [
            f'<tr><td class="f">{esc(item["path"])}</td><td>{esc(item["text"])}</td><td class="n">{esc(item["lines"])}</td></tr>'
            for item in group["items"]
        ]
    return "".join(rows)


def sheet_modules(data: dict, ids: list[str], title: str, heading: str) -> tuple[str, str]:
    groups = [g for g in data["modules"] if g["id"] in ids]
    return (
        title,
        f"""
<h2>{heading}</h2>
<table class="bom sw-mod sw-big">
  <thead><tr><th style="width:44mm">Файл</th><th>За что отвечает</th><th style="width:13mm;text-align:right">Строк</th></tr></thead>
  <tbody>{module_rows(groups)}</tbody>
</table>""",
    )


def sheet_data() -> tuple[str, str]:
    data_rows = "".join("<tr>" + "".join(f"<td>{esc(cell)}</td>" for cell in row) + "</tr>" for row in content.DATA)
    fault_rows = "".join(f"<tr><td><b>{esc(what)}</b></td><td>{esc(then)}</td></tr>" for what, then in content.FAULTS)
    return (
        "Программа: данные и сбои",
        f"""
<h2>Куда попадают данные и что будет, если что-то пошло не так</h2>
<table class="bom sw-data">
  <thead><tr><th style="width:68mm">Что</th><th style="width:66mm">Где лежит</th><th style="width:66mm">Кто видит</th><th>Сколько хранится</th></tr></thead>
  <tbody>{data_rows}</tbody>
</table>
<h3 style="margin-top:3mm">Сбои и попытки обойти осмотр</h3>
<table class="bom sw-data">
  <thead><tr><th style="width:112mm">Что случилось</th><th>Что делает программа</th></tr></thead>
  <tbody>{fault_rows}</tbody>
</table>""",
    )


def sheet_proof(data: dict) -> tuple[str, str]:
    proof = data["proof"]
    tiles = "".join(
        f"<div{' class=skip' if kind else ''}><b>{esc(big)}</b><span>{esc(small)}</span></div>"
        for big, small, kind in proof["tiles"]
    )
    tests = "".join(
        f'<tr><td class="f">{esc(name)}</td><td>{esc(about)}</td><td class="n">{esc(result)}</td></tr>'
        for name, about, result in proof["files"]
    )
    stages = "".join(f'<li>{esc(stage)} <span class="sw-ok">✓</span></li>' for stage in proof["stages"])
    gaps = "".join(f"<li>{esc(row)}</li>" for row in content.NOT_CHECKED)
    return (
        "Программа: проверка работоспособности",
        f"""
<h2>Проверка работоспособности программы</h2>
<p class="sw-lead">Итог настоящего прогона. {esc(proof["when"])}. Приборы и камера — эмуляторы; на железе программа не проверялась.</p>
<div class="sw-tiles">{tiles}</div>
<div class="sw-proof">
  <div>
    <table class="bom sw-mod">
      <thead><tr><th style="width:47mm">Набор тестов</th><th>Что проверяет</th><th style="width:23mm;text-align:right">Прошло</th></tr></thead>
      <tbody>{tests}</tbody>
    </table>
    <h3>Как повторить</h3>
    <pre>{esc(proof["howto"])}</pre>
  </div>
  <div>
    <h3>Сквозная проверка в браузере</h3>
    <ol>{stages}</ol>
    <h3>Что эти проверки не покрывают</h3>
    <ul>{gaps}</ul>
  </div>
</div>""",
    )


def tiles_html(rows: list[list[str]]) -> str:
    return "".join(
        f"<div{' class=skip' if kind else ''}><b>{esc(big)}</b><span>{esc(small)}</span></div>"
        for big, small, kind in rows
    )


def sheet_speed(data: dict) -> tuple[str, str]:
    rel = data["reliability"]
    time_rows = "".join(f'<tr><td>{esc(what)}</td><td class="n">{esc(value)}</td></tr>' for what, value in rel["time"])
    shift = "".join(f"<li>{esc(row)}</li>" for row in rel["shift"])
    queue_rows = "".join(
        f'<tr><td>{esc(when)}</td><td class="big">{esc(count)}</td></tr>' for when, count in rel["queue"]
    )
    queue_notes = "".join(f"<li>{esc(row)}</li>" for row in rel["queueNotes"])
    return (
        "Программа: скорость и смена в 200 осмотров",
        f"""
<h2>Скорость работы и смена в 200 осмотров</h2>
<p class="sw-lead">{esc(rel["lead"])} {esc(rel["note"])}</p>
<p class="sw-when">{esc(rel["when"])}</p>
<div class="sw-tiles">{tiles_html(rel["tiles"])}</div>
<div class="sw-rel">
  <div>
    <h3>Что забирает программа в одном осмотре</h3>
    <table class="bom"><tbody>{time_rows}</tbody></table>
    <p>{esc(rel["timeNote"])}</p>
  </div>
  <div>
    <h3>{esc(rel["shiftTitle"])}</h3>
    <ul>{shift}</ul>
  </div>
  <div>
    <h3>{esc(rel["queueTitle"])}</h3>
    <p style="margin-top:0">{esc(rel["queueLead"])}</p>
    <table class="bom">
      <thead><tr><th style="padding-left:0">Все должны пройти осмотр</th><th style="text-align:right;padding-right:0">Терминалов</th></tr></thead>
      <tbody>{queue_rows}</tbody>
    </table>
    <ul style="margin-top:2mm">{queue_notes}</ul>
  </div>
</div>""",
    )


def sheet_faults(data: dict) -> tuple[str, str]:
    rel = data["reliability"]
    fault_rows = "".join(
        f"<tr><td><b>{esc(what)}</b></td><td>{esc(then)}</td><td>{esc(measured)}</td></tr>"
        for what, then, measured in rel["faults"]
    )
    safety = "".join(f"<div><b>{esc(name)}</b>{esc(about)}</div>" for name, about in rel["safety"])
    limits = "".join(f"<li>{esc(row)}</li>" for row in rel["limits"])
    return (
        "Программа: сбои и сохранность данных",
        f"""
<h2>Сбои, устроенные на стенде намеренно, и сохранность данных</h2>
<p class="sw-when">{esc(rel["when"])}</p>
<table class="bom sw-faults">
  <thead><tr><th style="width:74mm">Что случилось</th><th>Что делает система</th><th style="width:86mm">Замер</th></tr></thead>
  <tbody>{fault_rows}</tbody>
</table>
<h3 style="margin-top:4mm">Как данные попадают в базу и не теряются</h3>
<div class="sw-safe">{safety}</div>
<h3 style="margin-top:4mm">Чего стенд не показывает</h3>
<ul class="sw-limits">{limits}</ul>""",
    )


def sheet_remote(data: dict) -> tuple[str, str]:
    rel = data["reliability"]
    actions = "".join(f"<tr><td><b>{esc(name)}</b></td><td>{esc(about)}</td></tr>" for name, about in rel["actions"])
    how = "".join(f"<li>{esc(row)}</li>" for row in rel["remoteHow"])
    shot = rel["shot"]
    return (
        "Программа: удалённое обслуживание терминала",
        f"""
<h2>Удалённое обслуживание терминала</h2>
<div class="sw-remote">
  <div>
    {shots([(shot["shot"], shot["cap"] + ". Снято с работающей программы на стенде")], "desk", 1)}
    <h3 style="margin-top:4mm">Как повторить замеры скорости и сбоев</h3>
    <pre>{esc(rel["howto"])}</pre>
  </div>
  <div>
    <h3>Шесть действий из кабинета администратора</h3>
    <table class="bom"><tbody>{actions}</tbody></table>
    <p>{esc(rel["actionsNote"])}</p>
    <h3 style="margin-top:3mm">Как устроен доступ</h3>
    <ul>{how}</ul>
    <p class="note" style="margin-top:3mm">На настоящем терминале и с настоящим узлом поддержки не проверялось:
    на стенде проверены отчёт о состоянии и перезапуск программы, остальные действия — тестами с подставной
    системной командой.</p>
  </div>
</div>""",
    )


def sheets(out: Path) -> list[tuple[str, str]]:
    prepare(out)
    data = assemble.data()
    return [
        sheet_scheme(),
        sheet_path_1(),
        sheet_path_2(),
        sheet_phone(),
        sheet_kiosk(),
        sheet_medic(),
        sheet_modules(data, ["server"], "Программа: модули сервера", "Модули программы: сервер"),
        sheet_modules(
            data,
            ["device", "web"],
            "Программа: модули терминала и экранов",
            "Модули программы: терминал и экраны в браузере",
        ),
        sheet_data(),
        sheet_speed(data),
        sheet_faults(data),
        sheet_remote(data),
        sheet_proof(data),
    ]
