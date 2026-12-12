"""Командная строка агента терминала."""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import signal
import sys
import tempfile
from pathlib import Path
from typing import Any

from . import __version__, hal, selfcheck
from .agent import Agent
from .api import ServerApi
from .config import DEFAULT_PATH, Config, from_dict, load
from .hal.base import MeasureError
from .kiosk import KioskServer, Screen
from .maintenance import EXIT_RESTART, RestartRequested
from .spool import Spool


def _config(args: argparse.Namespace) -> Config:
    if getattr(args, "server", None):
        # Быстрый запуск без файла настроек: все приборы — эмуляторы.
        spool = Path(tempfile.gettempdir()) / f"medosmotr-spool-{args.serial}"
        return from_dict(
            {
                "server": {"url": args.server, "serial": args.serial, "key": args.key},
                "kiosk": {"listen": args.listen},
                "agent": {"spool_dir": str(spool), "maint_dir": str(spool / "maint")},
                "camera": {"driver": "ffmpeg", "source": "test", "size": "640x480"},
                "environment": {"driver": "sim"},
                "sim": {"scenario": args.scenario, "speed": args.speed},
            }
        )
    return load(Path(args.config))


async def _run(cfg: Config) -> int:
    """Работать до остановки. Код возврата EXIT_RESTART — «запустите меня заново» (для systemd)."""
    instruments, camera = hal.build(cfg)
    api = ServerApi(cfg.server_url, cfg.serial, cfg.key)
    screen = Screen(cfg.serial)
    kiosk = KioskServer(screen, cfg.kiosk_host, cfg.kiosk_port)
    kiosk.start()
    agent = Agent(cfg, api, instruments, camera, screen, Spool(cfg.spool_dir, api), hal.build_environment(cfg))
    task = asyncio.create_task(agent.run())
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(sig, task.cancel)
    code = 0
    try:
        await task
    except asyncio.CancelledError:
        pass
    except RestartRequested as exc:
        logging.getLogger("medosmotr").warning("перезапуск программы: %s", exc)
        code = EXIT_RESTART
    finally:
        kiosk.stop()
        await api.close()
    return code


async def _check(cfg: Config) -> int:
    """Проверить, что все приборы на месте. Удобно при сборке и после замены прибора."""
    instruments, camera = hal.build(cfg)
    environment = hal.build_environment(cfg)
    failed = 0
    for device in [*instruments.values(), camera, environment]:
        info = device.describe()
        ok, detail = await device.check()
        failed += 0 if ok else 1
        mark = "исправен" if ok else "НЕИСПРАВЕН"
        print(f"{info['kind']:<16} {info['driver']:<10} {mark:<11} {detail}")
    conditions = await environment.read()
    synced = await selfcheck.clock_synced()
    titles = {
        "ambient_c": "воздух, °C",
        "humidity_pct": "влажность, %",
        "lux": "свет, лк",
        "case_closed": "корпус закрыт",
    }
    shown = ", ".join(f"{titles[k]}: {conditions[k]}" for k in titles if k in conditions) or "датчиков нет"
    print(f"условия: {shown}")
    print("часы сверены по сети: " + {True: "да", False: "НЕТ", None: "неизвестно"}[synced])
    print(f"контрольная сумма программы: {selfcheck.software_checksum()}")
    return 1 if failed else 0


async def _measure(cfg: Config, kind: str) -> int:
    """Одно измерение одним прибором — без сервера. Для отладки драйверов на стенде."""
    instruments, _camera = hal.build(cfg)
    instrument = instruments.get(kind)
    if instrument is None:
        print(f"нет прибора «{kind}», есть: {', '.join(instruments)}")
        return 2

    async def progress(stage: str, message: str, percent: int | None) -> None:
        print(f"  [{stage}] {message}" + (f" ({percent}%)" if percent is not None else ""))

    try:
        result: dict[str, Any] = await instrument.measure(progress)
    except MeasureError as exc:
        print(f"Не получилось: {exc.message} ({exc.code})")
        return 1
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="medosmotr-device", description="Агент терминала медосмотров")
    parser.add_argument("-c", "--config", default=str(DEFAULT_PATH), help="файл настроек (TOML)")
    parser.add_argument("-v", "--verbose", action="store_true")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("run", help="запустить терминал по файлу настроек")
    sub.add_parser("version", help="версия программы и её контрольная сумма (для списка выпущенных версий)")
    sub.add_parser("check", help="проверить приборы и камеру")
    measure = sub.add_parser("measure", help="выполнить одно измерение без сервера")
    measure.add_argument("kind", choices=list(hal.KINDS))

    demo = sub.add_parser("demo", help="запустить терминал с эмуляторами приборов (без файла настроек)")
    demo.add_argument("--server", required=True, help="адрес сервера, например http://localhost:8000")
    demo.add_argument("--serial", required=True)
    demo.add_argument("--key", required=True)
    demo.add_argument("--listen", default="127.0.0.1:8090", help="адрес страницы экрана терминала")
    demo.add_argument(
        "--scenario", default="normal", help="normal | alcohol | hypertension | after_rest | fever | fail_once"
    )
    demo.add_argument("--speed", type=float, default=1.0, help="множитель длительности измерений")

    args = parser.parse_args(argv)
    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    logging.getLogger("httpx").setLevel(logging.WARNING)
    if args.command == "version":
        print(f"{__version__} {selfcheck.software_checksum()}")
        return 0
    try:
        cfg = _config(args)
    except (OSError, ValueError) as exc:
        print(f"Ошибка настроек: {exc}", file=sys.stderr)
        return 2

    if args.command in ("run", "demo"):
        return asyncio.run(_run(cfg))
    if args.command == "check":
        return asyncio.run(_check(cfg))
    return asyncio.run(_measure(cfg, args.kind))


if __name__ == "__main__":
    sys.exit(main())
