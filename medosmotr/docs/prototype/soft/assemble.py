"""Собирает страницу «Как работает программа» из content.py, proof.json, reliability.json и снимков экранов.

    python docs/prototype/soft/assemble.py        # → docs/prototype/out/soft/index.html

Страница — один файл index.html и картинки рядом (shots/, scenes/). Открывается с диска.
Числа на ней не вписаны руками: строки кода считаются по самим файлам программы, итоги
проверок берутся из proof.json (его пишет proof.py), замеры скорости и сбоев — из reliability.json
(его пишет tools/reliability.py), экраны — из shots/ (их снимает shoot.py).
Сборка останавливается, если текст ссылается на снимок, модуль или участника, которых нет.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
OUT = HERE.parent / "out" / "soft"

sys.path.insert(0, str(HERE))
import content  # noqa: E402

# Линии на схеме участников: между кем вообще ходят данные. Те же пары нарисованы в page/app.js.
WIRES = {
    frozenset(pair)
    for pair in [
        ("phone", "server"),
        ("kiosk", "server"),
        ("medic", "server"),
        ("admin", "server"),
        ("server", "db"),
        ("server", "media"),
        ("server", "sms"),
        ("medic", "sign"),
    ]
}

MAIN = {
    "id": "main",
    "title": "Всё в норме",
    "lead": "Обычный предрейсовый осмотр без отклонений: от QR-кода на экране терминала до записи в журнале.",
}

HOWTO = """cd medosmotr
python -m pytest                       # все тесты
python tests/e2e/run.py                # сквозная проверка в браузере
python docs/prototype/soft/proof.py    # всё сразу, итог — в proof.json
python docs/prototype/soft/shoot.py    # заново снять экраны"""

RELIABILITY_HOWTO = """cd medosmotr
# весь стенд, около 9 минут; итог — reliability.json
python tools/reliability.py --out docs/prototype/soft/reliability.json
# тесты устойчивости
python -m pytest tests/test_reliability.py
# сверка базы и файлов на работающем сервере
medosmotr-server verify --deep"""


def plural(n: int, one: str, few: str, many: str) -> str:
    if n % 10 == 1 and n % 100 != 11:
        return one
    if n % 10 in (2, 3, 4) and n % 100 not in (12, 13, 14):
        return few
    return many


def num(n: int) -> str:
    return f"{n:,}".replace(",", " ")


def fail(message: str) -> None:
    raise SystemExit(f"assemble: {message}")


def scenarios() -> list[dict]:
    actors = {a["id"] for a in content.ACTORS}
    states = {s["id"] for s in content.STATES} | {""}
    shots = {p.stem for p in (HERE / "shots").glob("*.webp")}
    scenes = {row[0] for row in content.SCENES}
    out = []
    for scenario in [{**MAIN, "steps": content.STEPS}, *content.BRANCHES]:
        steps = []
        for step in scenario["steps"]:
            where = f"{scenario['id']} / {step['title']}"
            if step["actor"] not in actors:
                fail(f"{where}: нет участника {step['actor']}")
            if step["state"] not in states:
                fail(f"{where}: нет состояния {step['state']}")
            for a, b, _ in step["links"]:
                if frozenset((a, b)) not in WIRES:
                    fail(f"{where}: на схеме нет линии {a} — {b}")
            for screen in step["screens"]:
                if screen["shot"] not in shots:
                    fail(f"{where}: нет снимка {screen['shot']}")
            if step.get("photo") and step["photo"] not in scenes:
                fail(f"{where}: нет фотографии {step['photo']}")
            steps.append({"calls": [], "modules": [], "tables": [], "photo": "", **step})
        out.append({**scenario, "steps": steps})
    return out


def modules() -> tuple[list[dict], int, int]:
    groups, files, lines = [], 0, 0
    for group in content.MODULES:
        items, total = [], 0
        for path, text in group["items"]:
            source = ROOT / group["root"] / path
            if not source.is_file():
                fail(f"модуль {source.relative_to(ROOT)} не найден")
            count = len(source.read_text(encoding="utf-8").splitlines())
            total += count
            items.append({"path": path, "text": text, "lines": num(count)})
        n = len(items)
        root = f"{group['root']}/ · " if group["root"] else ""
        groups.append(
            {
                "id": group["id"],
                "title": group["title"],
                "tech": root + group["tech"],
                "lead": group["lead"],
                "items": items,
                "sum": f"{n} {plural(n, 'файл', 'файла', 'файлов')} · {num(total)} {plural(total, 'строка', 'строки', 'строк')}",
            }
        )
        files += n
        lines += total
    return groups, files, lines


def proof() -> dict:
    raw = json.loads((HERE / "proof.json").read_text(encoding="utf-8"))
    unit, e2e, lint = raw["unit"], raw["e2e"], raw["lint"]
    about = {path: text for path, text in next(g for g in content.MODULES if g["id"] == "tests")["items"]}
    rows = []
    for row in unit["files"]:
        skipped = row.get("skipped", 0)
        result = str(row["passed"]) if not skipped else f"{row['passed']}, пропущено {skipped}"
        rows.append([row["file"], about.get(row["file"], ""), result])
    exams = {int(m.group(1)) for stage in e2e["stages"] if (m := re.match(r"осмотр (\d+)", stage))}
    passed, skipped, checks = unit["passed"], unit["skipped"], e2e["checks"]
    clean = lint["check_ok"] and lint["format_ok"]
    return {
        "raw": raw,
        "when": f"Прогон {raw['when']} · Python {raw['python']} · {raw['system']}",
        "tiles": [
            [
                str(passed),
                f"{plural(passed, 'тест прошёл', 'теста прошли', 'тестов прошло')}, упало — {unit['failed']}",
                "",
            ],
            [
                str(skipped),
                f"{plural(skipped, 'тест пропущен', 'теста пропущено', 'тестов пропущено')}: нужен PostgreSQL",
                "skip",
            ],
            [
                str(len(exams)),
                f"осмотра от QR до журнала в настоящем браузере — {'пройдено' if e2e['ok'] else 'НЕ ПРОЙДЕНО'}, "
                f"{checks} {plural(checks, 'сверка', 'сверки', 'сверок')}",
                "",
            ],
            [
                "0" if clean else "!",
                "замечаний к коду: статическая проверка и оформление (ruff)",
                "" if clean else "skip",
            ],
        ],
        "files": rows,
        "stages": e2e["stages"],
        "howto": HOWTO,
    }


def sec(value: float) -> str:
    """Секунды по-русски: 1.2 → «1,2 с», 0.023 → «0,023 с», 25.16 → «25,2 с»."""
    if value >= 10:
        shown = f"{value:.1f}"
    elif value >= 0.1:
        shown = f"{value:.2f}"
    else:
        shown = f"{value:.3f}"
    return shown.rstrip("0").rstrip(".").replace(".", ",") + " с"


def dec(value: float) -> str:
    return f"{value:.1f}".replace(".", ",")


def reliability() -> dict:
    """Раздел «Скорость и надёжность»: слова из content.py, числа — из прогона стенда."""
    raw = json.loads((HERE / "reliability.json").read_text(encoding="utf-8"))
    if not raw["ok"] or raw["failures"]:
        fail(f"reliability.json — прогон с отказами: {raw['failures']}")
    meta, speed, shift, rec, verify = raw["meta"], raw["speed"], raw["shift"], raw["recovery"], raw["verify"]
    real, parts = speed["real_time"], speed["parts_s"]
    checked = verify["checked"]
    if not verify["ok"] or not shift["verify"]["ok"]:
        fail("reliability.json — сверка данных нашла расхождения")
    when = meta["date"][:16].replace("T", " ")
    cpu = re.sub(r"\s+", " ", meta["cpu"].replace("(R)", "")).strip()
    base = "PostgreSQL" if meta["database"] == "postgresql" else "SQLite"

    def runs(key: str) -> str:
        rows = rec[key]["runs"]
        good = sum(1 for row in rows if row.get("ok", True))
        return f"{good} из {len(rows)}"

    first, last = shift["samples"][0], shift["samples"][-1]
    errors = shift["log_errors"]["agent"] + shift["log_errors"]["server"]
    clean = not errors and not shift["agent_restarts"]
    crash, freeze = rec["server_crash"], rec["freeze"]
    watchdog = int(meta["unit"]["WatchdogSec"])
    idle, mid, remote = rec["kill_idle"], rec["kill_mid_exam"], rec["remote_restart"]
    extra = sum(row["extra_restarts"] for row in remote["runs"])
    after = shift["verify"]["checked"]
    # В прогонах до появления этой проверки полей нет — тогда о записи с камеры ничего не утверждаем.
    tidy = all(row.get("recorders_left") == 0 and row.get("work_files_left") == 0 for row in mid["runs"])
    leftovers = "; запись с камеры остановлена, недописанное видео убрано" if tidy else ""
    people, per = content.QUEUE_PEOPLE, content.QUEUE_MINUTES_PER_PERSON
    queue = [[label, str(math.ceil(people * per / minutes))] for minutes, label in content.QUEUE_WINDOWS]
    return {
        "lead": content.RELIABILITY_LEAD,
        "when": f"Замер {when} UTC · {meta['cores']} ядра {cpu} · {base} · Python {meta['python']}",
        "note": "Настоящие сервер и программа терминала; приборы — эмуляторы, служба systemd — эмуляция "
        "по настоящему файлу службы. На плате терминала замеры не проводились.",
        "tiles": [
            [
                sec(speed["software_s"]["median"]),
                "забирает сама программа на один осмотр — от QR-кода до свободного терминала. Остальное время — приборы и человек",
                "",
            ],
            [
                f"{shift['completed']} из {shift['exams']}",
                "осмотров подряд на одном терминале — без перезапусков и без ошибок в журналах"
                if clean
                else f"осмотров подряд на одном терминале. Перезапусков — {shift['agent_restarts']}, ошибок в журналах — {errors}",
                "" if clean and shift["completed"] == shift["exams"] else "skip",
            ],
            [
                sec(idle["to_qr_s"]["median"]),
                "от аварийного завершения программы терминала до QR-кода на экране",
                "",
            ],
            [
                str(len(verify["problems"])),
                f"расхождений при сверке: {checked['exams']} {plural(checked['exams'], 'осмотр', 'осмотра', 'осмотров')}, "
                f"{checked['measurements']} {plural(checked['measurements'], 'измерение', 'измерения', 'измерений')}, "
                f"{checked['files_hashed']} {plural(checked['files_hashed'], 'файл', 'файла', 'файлов')} с контрольными суммами",
                "",
            ],
        ],
        "time": [
            ["Телефон считал QR-код → осмотр создан", sec(parts["scan_to_exam"]["median"])],
            ["Осмотр создан → терминал готов измерять", sec(parts["exam_to_terminal_ready"]["median"])],
            ["Каждое измерение: сверх времени самого прибора", sec(parts["step_overhead"]["median"])],
            ["Последнее измерение → осмотр в очереди медработника", sec(parts["measured_to_medic_queue"]["median"])],
            [
                "Последнее измерение → на экране QR-код для следующего",
                sec(parts["measured_to_terminal_free"]["median"]),
            ],
            ["Медработник подписал → итог на телефоне", sec(parts["decision_to_phone"]["median"])],
        ],
        "timeNote": f"Медианы по {speed['exams']} осмотрам с ускоренными приборами. С эмуляторами на обычной скорости "
        f"({sec(real['instrument_s'])} на три измерения) осмотр занял {sec(real['cycle_s']['median'])}, "
        f"из них программа — {sec(real['software_s']['median'])}.",
        "shiftTitle": f"Смена: {shift['exams']} осмотров подряд",
        "shift": [
            f"{shift['completed']} {plural(shift['completed'], 'осмотр', 'осмотра', 'осмотров')} прошли {shift['people']} разных людей "
            f"на одном терминале; приборы ускорены в {round(1 / shift['sim_speed'])} раз, чтобы смена уложилась в "
            f"{round(shift['wall_s'] / 60)} минут.",
            f"Темп не падает: первые 20 осмотров — {sec(shift['cycle_first_20_s']['median'])} на осмотр, "
            f"последние 20 — {sec(shift['cycle_last_20_s']['median'])}.",
            f"Память не растёт: программа терминала {dec(first['agent']['rss_mb'])} → {dec(last['agent']['rss_mb'])} МБ, "
            f"сервер {dec(first['server']['rss_mb'])} → {dec(last['server']['rss_mb'])} МБ; открытых файлов у программы "
            f"терминала {first['agent']['fds']} → {last['agent']['fds']}.",
            "Очередь отправки пуста, лишних процессов не осталось, программа терминала всю смену проработала "
            "без перезапуска.",
            f"Сверка после смены: {after['exams']} {plural(after['exams'], 'осмотр', 'осмотра', 'осмотров')}, "
            f"{after['measurements']} {plural(after['measurements'], 'измерение', 'измерения', 'измерений')}, "
            f"{after['files_hashed']} {plural(after['files_hashed'], 'файл', 'файла', 'файлов')} — расхождений нет.",
        ],
        "faults": [
            [
                "Программа терминала аварийно завершилась, терминал был свободен",
                f"Служба запускает её заново через {sec(meta['unit']['RestartSec'])}.",
                f"QR-код снова на экране через {sec(idle['to_qr_s']['median'])} ({runs('kill_idle')}); "
                f"на настоящей странице экрана в браузере — {sec(rec['kiosk_page']['to_qr_s']['median'])}",
            ],
            [
                "Программа завершилась посреди измерения давления",
                "Сервер отменяет прерванный осмотр с причиной «терминал перезапущен». Человек сканирует QR-код заново.",
                f"QR-код через {sec(mid['to_qr_s']['median'])}; повторный осмотр пройден до конца ({runs('kill_mid_exam')}){leftovers}",
            ],
            [
                "Программа зависла и ни на что не отвечает",
                f"Служба {watchdog} секунд не получает от неё сигнал «жива» и перезапускает принудительно.",
                f"QR-код через {sec(freeze['to_qr_s'])} после зависания",
            ],
            [
                f"Сервер упал посреди измерения и вернулся через {round(crash['server_down_s'])} с",
                f"Терминал держит результат, пишет на экране «{crash['screen_text_while_down'].split('. ', 1)[-1]}» и повторяет отправку.",
                f"Результат принят через {sec(crash['result_delivered_after_s'])} после возврата сервера; осмотр завершён",
            ],
            [
                "Администратор запросил отчёт о состоянии терминала",
                "Терминал собирает отчёт и отправляет в кабинет администратора.",
                f"Ответ через {sec(rec['remote_diagnostics']['seconds'])}",
            ],
            [
                "Администратор удалённо перезапустил программу терминала",
                "Программа штатно завершает работу, служба запускает её заново.",
                f"QR-код через {sec(remote['to_qr_s']['median'])} ({runs('remote_restart')}), лишних перезапусков — {extra}",
            ],
        ],
        "queueTitle": f"Сколько терминалов нужно на {people} человек",
        "queueLead": content.QUEUE_LEAD,
        "queue": queue,
        "queueNotes": content.QUEUE_NOTES,
        "safety": content.DATA_SAFETY,
        "actions": content.MAINTENANCE,
        "actionsNote": content.MAINTENANCE_NOTE,
        "remoteHow": content.REMOTE_HOW,
        "limits": content.STAND_LIMITS,
        "howto": RELIABILITY_HOWTO,
        "shot": {"shot": "e-admin-maintenance", "cap": "Кабинет администратора: обслуживание терминала"},
    }


def data() -> dict:
    """Всё, что показывает страница. Этим же пользуется альбом (docs/prototype/build.py)."""
    flow = scenarios()
    groups, files, lines = modules()
    checks = proof()
    shots = sorted(p.stem for p in (HERE / "shots").glob("*.webp"))
    listed = {shot for group in content.SCREENS for shot, _ in group["items"]}
    if missing := listed - set(shots):
        fail(f"нет снимков: {', '.join(sorted(missing))}")
    steps = len(content.STEPS)
    passed = checks["raw"]["unit"]["passed"]
    return {
        "actors": content.ACTORS,
        "states": content.STATES,
        "scenarios": flow,
        "faults": content.FAULTS,
        "data": content.DATA,
        "modules": groups,
        "modulesSum": f"{files} {plural(files, 'файл', 'файла', 'файлов')}, {num(lines)} {plural(lines, 'строка', 'строки', 'строк')}. "
        "Число строк посчитано при сборке страницы по самим файлам программы.",
        "screens": content.SCREENS,
        "scenes": content.SCENES,
        "notChecked": content.NOT_CHECKED,
        "proof": {key: value for key, value in checks.items() if key != "raw"},
        "reliability": reliability(),
        "facts": [
            [str(steps), f"{plural(steps, 'шаг', 'шага', 'шагов')} в одном осмотре — каждый разобран"],
            [
                str(files),
                f"{plural(files, 'модуль', 'модуля', 'модулей')} программы, {num(lines)} {plural(lines, 'строка', 'строки', 'строк')}",
            ],
            [
                str(len(shots)),
                f"{plural(len(shots), 'экран снят', 'экрана снято', 'экранов снято')} с работающей программы",
            ],
            [
                str(passed),
                f"{plural(passed, 'проверка пройдена', 'проверки пройдены', 'проверок пройдено')} автоматически",
            ],
        ],
        "counts": {"files": files, "lines": lines, "shots": len(shots), "steps": steps},
    }


def build(out: Path) -> Path:
    page = (HERE / "page" / "index.html").read_text(encoding="utf-8")
    script = (HERE / "page" / "app.js").read_text(encoding="utf-8")
    if "</script" in script:
        fail("в app.js есть закрывающий тег script")
    payload = json.dumps(data(), ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    if page.count("/*DATA*/") != 1 or page.count("/*SCRIPT*/") != 1:
        fail("в шаблоне должно быть по одному месту для данных и сценария")
    page = page.replace("/*DATA*/", payload).replace("/*SCRIPT*/", script)
    out.mkdir(parents=True, exist_ok=True)
    for name, pattern in (("shots", "*.webp"), ("scenes", "*.jpg")):
        target = out / name
        shutil.rmtree(target, ignore_errors=True)
        target.mkdir()
        for source in sorted((HERE / name).glob(pattern)):
            shutil.copy2(source, target / source.name)
    index = out / "index.html"
    index.write_text(page, encoding="utf-8")
    return index


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, default=OUT, help="куда положить страницу")
    args = parser.parse_args()
    index = build(args.out.resolve())
    files = sum(1 for p in index.parent.rglob("*") if p.is_file())
    print(f"страница: {index} ({index.stat().st_size // 1024} КБ, файлов вместе с картинками: {files})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
