"""Сквозная проверка в настоящем браузере.

Поднимает сервер и три терминала с эмуляторами приборов (на втором «водитель»
выпил, на третьем пришёл с повышенным давлением), а затем сценарий в Chromium
проходит весь путь: QR на экране терминала, телефон водителя, рабочее место
медработника, кабинет администратора.

    python tests/e2e/run.py --out /tmp/shots

Тот же стенд можно отдать другому сценарию — так снимаются экраны для альбома
(docs/prototype/soft): --flow задаёт сценарий, --camera и --photo — что «видит»
камера терминала и какое фото лежит в карточке работника.

Нужны: node c пакетом playwright и его Chromium, ffmpeg.
В сборке Chromium от Playwright нет кодека H.264, поэтому здесь терминалы пишут
видео в VP9. На настоящем терминале — H.264 (см. deploy/device/device.example.toml).
"""

from __future__ import annotations

import argparse
import os
import re
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def wait_http(url: str, timeout: float = 30.0) -> None:
    deadline = time.monotonic() + timeout
    while True:
        try:
            with urllib.request.urlopen(url, timeout=2) as reply:  # noqa: S310 — только свой localhost
                if reply.status == 200:
                    return
        except OSError:
            pass
        if time.monotonic() > deadline:
            raise RuntimeError(f"не дождались {url}")
        time.sleep(0.2)


def device_config(
    path: Path, server: str, serial: str, key: str, port: int, scenario: str, speed: float, camera: str = "test"
) -> None:
    path.write_text(
        f"""
[server]
url = "{server}"
serial = "{serial}"
key = "{key}"

[kiosk]
listen = "127.0.0.1:{port}"

[agent]
spool_dir = "{path.parent / ("spool-" + serial)}"
model = "стенд"

[camera]
driver = "ffmpeg"
source = "{camera}"
size = "640x480"
encoder = "libvpx-vp9"
encoder_args = ["-b:v", "500k", "-deadline", "realtime", "-cpu-used", "8"]

[environment]
driver = "sim"

[sim]
scenario = "{scenario}"
speed = {speed}
""",
        encoding="utf-8",
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=None, help="куда сложить снимки экранов")
    parser.add_argument("--speed", type=float, default=0.35, help="множитель длительности измерений")
    parser.add_argument("--flow", type=Path, default=HERE / "flow.cjs", help="сценарий для браузера")
    parser.add_argument(
        "--camera", type=Path, nargs="+", default=None,
        help="ролики вместо тестовой картинки камеры: один на все терминалы или по одному на каждый",
    )  # fmt: skip
    parser.add_argument("--photo", type=Path, default=None, help="фото для карточки работника")
    args = parser.parse_args()

    work = Path(tempfile.mkdtemp(prefix="medosmotr-e2e-"))
    out = (args.out or work / "shots").resolve()
    out.mkdir(parents=True, exist_ok=True)
    port, kiosk_a, kiosk_b, kiosk_c = free_port(), free_port(), free_port(), free_port()
    clips = [f"file:{clip.resolve()}" for clip in args.camera or []]
    cam_a, cam_b, cam_c = (clips[i % len(clips)] if clips else "test" for i in range(3))
    server = f"http://127.0.0.1:{port}"
    env = {
        **os.environ,
        "MEDOSMOTR_DATABASE_URL": os.environ.get("MEDOSMOTR_TEST_DATABASE_URL")
        or f"sqlite+aiosqlite:///{work / 'e2e.db'}",
        "MEDOSMOTR_MEDIA_DIR": str(work / "media"),
        "MEDOSMOTR_PUBLIC_BASE_URL": server,
        "MEDOSMOTR_SECRET_KEY": "e2e-secret",
        "MEDOSMOTR_DEV_MODE": "1",
        # Перерыв перед повторным измерением давления: в жизни 5–10 минут, здесь — секунды.
        "MEDOSMOTR_BP_REPEAT_MIN_S": "8",
        "MEDOSMOTR_BP_REPEAT_MAX_S": "120",
        # Освобождение терминала на время перерыва: осмотр уходит на паузу, вернуться можно по QR.
        "MEDOSMOTR_RELEASE_TERMINAL_FOR_BP_REPEAT": "1",
    }
    python = sys.executable
    procs: list[subprocess.Popen] = []
    logs = []

    def spawn(name: str, *cmd: str) -> None:
        log = open(work / f"{name}.log", "wb")  # noqa: SIM115 — живёт до конца прогона
        logs.append(log)
        procs.append(subprocess.Popen(cmd, env=env, stdout=log, stderr=subprocess.STDOUT))  # noqa: S603

    try:
        subprocess.run(
            [python, "-m", "medosmotr_server.cli", "seed-demo", "--device-serial", "T-0001", "--device-key", "e2e-key-1"],
            env=env, check=True, capture_output=True,
        )  # fmt: skip
        created = subprocess.run(
            [python, "-m", "medosmotr_server.cli", "create-device", "--serial", "T-0002", "--org-id", "1",
             "--location", "Гараж № 2"],
            env=env, check=True, capture_output=True, text=True,
        )  # fmt: skip
        key_b = re.search(r":\s*(\S+)\s*$", created.stdout.strip()).group(1)
        created = subprocess.run(
            [python, "-m", "medosmotr_server.cli", "create-device", "--serial", "T-0003", "--org-id", "1",
             "--location", "Проходная"],
            env=env, check=True, capture_output=True, text=True,
        )  # fmt: skip
        key_c = re.search(r":\s*(\S+)\s*$", created.stdout.strip()).group(1)

        spawn("server", python, "-m", "medosmotr_server.cli", "serve", "--host", "127.0.0.1", "--port", str(port))
        wait_http(f"{server}/api/health")

        device_config(work / "a.toml", server, "T-0001", "e2e-key-1", kiosk_a, "normal", args.speed, cam_a)
        device_config(work / "b.toml", server, "T-0002", key_b, kiosk_b, "alcohol", args.speed, cam_b)
        spawn("device-a", python, "-m", "medosmotr_device", "-c", str(work / "a.toml"), "run")
        device_config(work / "c.toml", server, "T-0003", key_c, kiosk_c, "after_rest", args.speed, cam_c)
        spawn("device-b", python, "-m", "medosmotr_device", "-c", str(work / "b.toml"), "run")
        spawn("device-c", python, "-m", "medosmotr_device", "-c", str(work / "c.toml"), "run")
        wait_http(f"http://127.0.0.1:{kiosk_a}/")
        wait_http(f"http://127.0.0.1:{kiosk_b}/")
        wait_http(f"http://127.0.0.1:{kiosk_c}/")

        photo = args.photo.resolve() if args.photo else work / "reference.jpg"
        if not args.photo:
            subprocess.run(
                ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=640x480",
                 "-frames:v", "1", str(photo)],
                check=True,
            )  # fmt: skip

        flow = subprocess.run(
            ["node", str(args.flow.resolve())],
            env={
                **os.environ,
                "MEDOSMOTR_URL": server,
                "KIOSK_NORMAL": f"http://127.0.0.1:{kiosk_a}",
                "KIOSK_ALCOHOL": f"http://127.0.0.1:{kiosk_b}",
                "KIOSK_REST": f"http://127.0.0.1:{kiosk_c}",
                "REF_PHOTO": str(photo),
                "OUT_DIR": str(out),
            },
            check=False,
        )
        print(f"снимки экранов: {out}\nжурналы сервера и терминалов: {work}")
        return flow.returncode
    finally:
        for proc in procs:
            proc.terminate()
        for proc in procs:
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
        for log in logs:
            log.close()


if __name__ == "__main__":
    sys.exit(main())
