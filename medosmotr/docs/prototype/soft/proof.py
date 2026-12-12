"""Проверки программы → proof.json: что запускалось и чем кончилось.

Страница «Как работает программа» и лист альбома «Проверка работоспособности» показывают
не обещания, а итог настоящего прогона. Этот файл его и записывает:

    python docs/prototype/soft/proof.py

Запускает проверку оформления кода (ruff), все тесты (pytest) и сквозную проверку в браузере
(tests/e2e/run.py). Нужны: node c пакетом playwright и его Chromium, ffmpeg.
"""

from __future__ import annotations

import json
import platform
import subprocess
import sys
import tempfile
import time
import xml.etree.ElementTree as ET
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]


def run(*cmd: str) -> tuple[int, str, float]:
    started = time.monotonic()
    done = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, check=False)  # noqa: S603
    return done.returncode, done.stdout + done.stderr, round(time.monotonic() - started, 1)


def lint() -> dict:
    bin_dir = Path(sys.executable).parent
    check, _, _ = run(str(bin_dir / "ruff"), "check", ".")
    fmt, _, _ = run(str(bin_dir / "ruff"), "format", "--check", ".")
    return {"check_ok": check == 0, "format_ok": fmt == 0}


def unit(work: Path) -> dict:
    report = work / "junit.xml"
    code, _, seconds = run(sys.executable, "-m", "pytest", f"--junitxml={report}")
    files: Counter[str] = Counter()
    skipped: Counter[str] = Counter()
    skipped_in: Counter[str] = Counter()
    passed = failed = 0
    for case in ET.parse(report).getroot().iter("testcase"):  # noqa: S314 — свой же отчёт pytest
        name = case.get("classname", "").split(".")[-1]
        files[name] += 0
        skip = case.find("skipped")
        if skip is not None:
            skipped[skip.get("message", "").split(": ", 1)[-1]] += 1
            skipped_in[name] += 1
        elif case.find("failure") is not None or case.find("error") is not None:
            failed += 1
        else:
            passed += 1
            files[name] += 1
    return {
        "ok": code == 0,
        "passed": passed,
        "failed": failed,
        "skipped": sum(skipped.values()),
        "skip_reasons": [{"reason": reason, "count": count} for reason, count in skipped.items()],
        "seconds": seconds,
        "files": [
            {"file": f"tests/{name}.py", "passed": count, "skipped": skipped_in[name]}
            for name, count in sorted(files.items())
        ],
    }


def e2e(work: Path) -> dict:
    code, output, seconds = run(sys.executable, "tests/e2e/run.py", "--out", str(work / "shots"))
    lines = output.splitlines()
    return {
        "ok": code == 0 and "сквозная проверка пройдена" in output,
        "seconds": seconds,
        "shots": sum(1 for line in lines if line.strip().startswith("снимок:")),
        "stages": [line for line in lines if line and not line.startswith((" ", "снимки", "журналы"))],
        "checks": (ROOT / "tests" / "e2e" / "flow.cjs").read_text(encoding="utf-8").count("check("),
    }


def main() -> int:
    work = Path(tempfile.mkdtemp(prefix="medosmotr-proof-"))
    proof = {
        "when": datetime.now(UTC).strftime("%Y-%m-%d %H:%M UTC"),
        "python": platform.python_version(),
        "system": f"{platform.system()} {platform.machine()}",
        "lint": lint(),
        "unit": unit(work),
        "e2e": e2e(work),
    }
    (HERE / "proof.json").write_text(json.dumps(proof, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    unit_part, e2e_part = proof["unit"], proof["e2e"]
    print(
        f"тесты: {unit_part['passed']} прошло, {unit_part['failed']} упало, {unit_part['skipped']} пропущено; "
        f"сквозная проверка: {'пройдена' if e2e_part['ok'] else 'НЕ пройдена'}"
    )
    return 0 if unit_part["ok"] and e2e_part["ok"] and all(proof["lint"].values()) else 1


if __name__ == "__main__":
    sys.exit(main())
