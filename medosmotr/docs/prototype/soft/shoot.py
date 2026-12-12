"""Съёмка экранов программы для альбома и страницы «Как работает программа».

Поднимает тот же стенд, что и сквозная проверка (tests/e2e/run.py): сервер и три терминала
с эмуляторами приборов, — и проводит по нему сценарий capture.cjs. Экраны настоящие: это
работающая программа, а не рисунки. Не настоящие только люди и приборы:

  * вместо камеры терминалы показывают ролики, собранные из фотографий в people/
    (фотографии сгенерированы, таких людей не существует);
  * вместо алкотестера, тонометра и термометра — эмуляторы из medosmotr_device.hal.sim.

    python docs/prototype/soft/shoot.py            # → docs/prototype/soft/shots/*.webp

Нужны: node c пакетом playwright и его Chromium, ffmpeg с libvpx и libwebp.
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
PEOPLE = HERE / "people"
SHOTS = HERE / "shots"

# Что «видит» камера по ходу осмотра, секунды: сел, дует в мундштук, сидит с манжетой,
# подносит лоб к датчику, снова сидит. capture.cjs начинает измерения под это расписание.
SCHEDULE = [("1", 3.5), ("2", 6.5), ("3", 10.0), ("4", 7.0), ("1", 63.0)]
WHO = ["ivanov", "petrov", "smirnova"]  # по терминалам: T-0001, T-0002, T-0003

# Ширина готовых картинок: телефон, экран терминала, рабочее место в браузере.
WIDTHS = {"phone": 600, "kiosk": 1024, "medic": 1600, "admin": 1600}
FFMPEG = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y"]


def clip(who: str, work: Path) -> Path:
    """Ролик «с камеры»: фотографии сменяют друг друга по расписанию, поверх — лёгкий шум матрицы."""
    listing = work / f"{who}.txt"
    lines = []
    for pose, seconds in SCHEDULE:
        lines += [f"file '{PEOPLE / f'{who}-{pose}.jpg'}'", f"duration {seconds}"]
    lines.append(f"file '{PEOPLE / f'{who}-{SCHEDULE[-1][0]}.jpg'}'")
    listing.write_text("\n".join(lines) + "\n", encoding="utf-8")
    out = work / f"{who}.webm"
    subprocess.run(
        [*FFMPEG, "-f", "concat", "-safe", "0", "-i", str(listing),
         "-vf", "fps=15,scale=640:480,noise=alls=5:allf=t,format=yuv420p",
         "-c:v", "libvpx-vp9", "-b:v", "900k", "-deadline", "realtime", "-cpu-used", "6", str(out)],
        check=True,
    )  # fmt: skip
    return out


def convert(raw: Path, wipe: bool = True) -> int:
    """Снимки экрана → WebP нужной ширины. Имя снимка говорит, чей это экран."""
    if wipe:
        shutil.rmtree(SHOTS, ignore_errors=True)
    SHOTS.mkdir(parents=True, exist_ok=True)
    count = 0
    for png in sorted(raw.glob("*.png")):
        width = next(w for key, w in WIDTHS.items() if f"-{key}-" in png.name)
        subprocess.run(
            [*FFMPEG, "-i", str(png), "-vf", f"scale={width}:-2:flags=lanczos",
             "-c:v", "libwebp", "-quality", "84", "-compression_level", "6", str(SHOTS / f"{png.stem}.webp")],
            check=True,
        )  # fmt: skip
        count += 1
    return count


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--speed", type=float, default=0.6, help="множитель длительности измерений")
    parser.add_argument("--keep", type=Path, default=None, help="куда сложить исходные снимки PNG")
    parser.add_argument(
        "--admin", action="store_true", help="переснять только экраны «Терминалы» и «Обслуживание» (полминуты)"
    )
    args = parser.parse_args()

    work = Path(tempfile.mkdtemp(prefix="medosmotr-shoot-"))
    raw = (args.keep or work / "raw").resolve()
    if args.admin:
        run = subprocess.run(
            [sys.executable, str(ROOT / "tests" / "e2e" / "run.py"), "--flow", str(HERE / "capture_admin.cjs"),
             "--out", str(raw)],
            check=False,
        )  # fmt: skip
        if run.returncode != 0:
            return run.returncode
        print(f"готово: {convert(raw, wipe=False)} экрана в {SHOTS}")
        return 0
    clips = [str(clip(who, work)) for who in WHO]
    run = subprocess.run(
        [sys.executable, str(ROOT / "tests" / "e2e" / "run.py"), "--flow", str(HERE / "capture.cjs"),
         "--camera", *clips, "--speed", str(args.speed), "--out", str(raw)],
        env={**os.environ, "SOFT_PHOTOS": str(PEOPLE)},
        check=False,
    )  # fmt: skip
    if run.returncode != 0:
        return run.returncode
    print(f"готово: {convert(raw)} экранов в {SHOTS}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
