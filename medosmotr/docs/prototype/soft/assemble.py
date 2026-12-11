"""Собирает страницу «Как работает программа» из content.py, proof.json и снимков экранов.

    python docs/prototype/soft/assemble.py        # → docs/prototype/out/soft/index.html

Страница — один файл index.html и картинки рядом (shots/, scenes/). Открывается с диска.
Числа на ней не вписаны руками: строки кода считаются по самим файлам программы, итоги
проверок берутся из proof.json (его пишет proof.py), экраны — из shots/ (их снимает shoot.py).
Сборка останавливается, если текст ссылается на снимок, модуль или участника, которых нет.
"""

from __future__ import annotations

import argparse
import json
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
