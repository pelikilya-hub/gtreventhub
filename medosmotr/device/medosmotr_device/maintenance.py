"""Удалённое обслуживание терминала: самочувствие, отчёт о состоянии и короткий список действий.

Терминал стоит на площадке, специалист — в другом городе. Всё, что ему может понадобиться
срочно, сделано без входящих подключений: сервер кладёт задание в ту же очередь команд, по
которой идут осмотры, терминал забирает его сам.

Действий шесть, и других сервер попросить не может:

  diagnostics     собрать отчёт: система, диск, очередь отправки, приборы, хвост журнала
  restart_agent   перезапустить эту программу (выходит сама, systemd запускает заново)
  restart_screen  перезапустить экран (браузер киоска)
  reboot          перезагрузить компьютер терминала
  remote_on       открыть удалённый доступ для специалиста (служба medosmotr-remote)
  remote_off      закрыть его

Последние четыре требуют прав root, а программа работает от обычного пользователя. Поэтому
она лишь кладёт пустой файл с названием действия в папку просьб; за папкой следит
служба systemd (medosmotr-maint.path), которая запускает от root короткий сценарий
deploy/device/medosmotr-maint. Сценарий смотрит только на имя файла и знает только эти
четыре действия — параметров у просьбы нет. Куда ведёт удалённый доступ, написано в файлах
на самом терминале; с сервера это изменить нельзя.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import platform
import shutil
import socket
import time
from collections import deque
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

log = logging.getLogger("medosmotr.maintenance")

STARTED_AT = time.monotonic()

# Действие сервера → имя файла-просьбы для сценария с правами root.
PRIVILEGED = {
    "restart_screen": "restart-screen",
    "reboot": "reboot",
    "remote_on": "remote-on",
    "remote_off": "remote-off",
}
ACTIONS = ("diagnostics", "restart_agent", *PRIVILEGED)

# Код выхода «перезапустите меня»: systemd перезапускает программу при любом выходе,
# а по этому коду в журнале видно, что перезапуск был намеренным.
EXIT_RESTART = 75


class RestartRequested(Exception):
    """Программе пора завершиться, чтобы её запустили заново."""


# ------------------------------------------------------------------ журнал


class LogTail(logging.Handler):
    """Последние строки журнала программы — в памяти, чтобы отдать их в отчёте о состоянии."""

    def __init__(self, capacity: int = 300) -> None:
        super().__init__(level=logging.INFO)
        self._lines: deque[str] = deque(maxlen=capacity)
        self.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))

    def emit(self, record: logging.LogRecord) -> None:
        try:
            self._lines.append(self.format(record)[:500])
        except Exception:  # noqa: BLE001 — журнал не должен ронять программу
            pass

    def lines(self) -> list[str]:
        return list(self._lines)


LOG_TAIL = LogTail()


def install_log_tail() -> None:
    logger = logging.getLogger("medosmotr")
    if LOG_TAIL not in logger.handlers:
        logger.addHandler(LOG_TAIL)


# ------------------------------------------------------------- самочувствие


def _read_number(path: str) -> float | None:
    try:
        return float(Path(path).read_text().split()[0])
    except (OSError, ValueError, IndexError):
        return None


def _meminfo() -> dict[str, int]:
    """Память в мегабайтах: всего и доступно."""
    found: dict[str, int] = {}
    try:
        for line in Path("/proc/meminfo").read_text().splitlines():
            name, _, rest = line.partition(":")
            if name in ("MemTotal", "MemAvailable"):
                found[name] = int(rest.split()[0]) // 1024
    except (OSError, ValueError, IndexError):
        pass
    return found


def _cpu_temp() -> float | None:
    """Самая горячая зона процессора, °C. На платах без датчика — None."""
    hottest: float | None = None
    for zone in sorted(Path("/sys/class/thermal").glob("thermal_zone*/temp")):
        value = _read_number(str(zone))
        if value is None:
            continue
        celsius = value / 1000 if value > 200 else value
        if -40 < celsius < 150 and (hottest is None or celsius > hottest):
            hottest = celsius
    return None if hottest is None else round(hottest, 1)


def _spool_backlog(spool_dir: Path) -> tuple[int, int, float | None]:
    """Очередь отправки: сколько файлов, сколько мегабайт и сколько секунд ждёт самый старый."""
    files, size, oldest = 0, 0, None
    try:
        for path in (spool_dir / "files").iterdir():
            stat = path.stat()
            files += 1
            size += stat.st_size
            oldest = stat.st_mtime if oldest is None else min(oldest, stat.st_mtime)
    except OSError:
        pass
    return files, size // (1024 * 1024), None if oldest is None else max(0.0, time.time() - oldest)


def _disk(spool_dir: Path) -> tuple[int | None, int | None]:
    try:
        usage = shutil.disk_usage(spool_dir)
    except OSError:
        return None, None
    return usage.total // (1024 * 1024), usage.free // (1024 * 1024)


def health(spool_dir: Path, remote_access: bool | None = None) -> dict[str, Any]:
    """Короткая сводка для каждого выхода на связь. Чего узнать нельзя, того в ней нет."""
    _total, free = _disk(spool_dir)
    files, megabytes, _oldest = _spool_backlog(spool_dir)
    boot = _read_number("/proc/uptime")
    try:
        load1: float | None = round(os.getloadavg()[0], 2)
    except OSError:
        load1 = None
    found = {
        "uptime_s": int(time.monotonic() - STARTED_AT),
        "boot_s": None if boot is None else int(boot),
        "disk_free_mb": free,
        "spool_files": files,
        "spool_mb": megabytes,
        "cpu_temp_c": _cpu_temp(),
        "mem_free_mb": _meminfo().get("MemAvailable"),
        "load1": load1,
        "remote_access": remote_access,
    }
    return {key: value for key, value in found.items() if value is not None}


def _local_address(server_url: str) -> str | None:
    """Адрес, с которого терминал выходит к серверу (пакеты при этом не отправляются)."""
    host = urlsplit(server_url).hostname
    if not host:
        return None
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect((host, 9))
            return sock.getsockname()[0]
    except OSError:
        return None


def diagnostics(
    *,
    version: str,
    checksum: str,
    serial: str,
    server_url: str,
    spool_dir: Path,
    instruments: list[dict[str, Any]],
    exam_id: str | None,
    screen_mode: str,
    link: dict[str, Any],
    remote_access: bool | None,
) -> dict[str, Any]:
    """Подробный отчёт о состоянии терминала. Сведений о людях и осмотрах в нём нет."""
    total, free = _disk(spool_dir)
    files, megabytes, oldest = _spool_backlog(spool_dir)
    memory = _meminfo()
    boot = _read_number("/proc/uptime")
    try:
        load = [round(value, 2) for value in os.getloadavg()]
    except OSError:
        load = []
    return {
        "collected_at": datetime.now(timezone.utc).isoformat(),
        "agent": {
            "serial": serial,
            "version": version,
            "checksum": checksum,
            "uptime_s": int(time.monotonic() - STARTED_AT),
            "pid": os.getpid(),
            "screen": screen_mode,
            "exam_in_progress": exam_id is not None,
        },
        "system": {
            "kernel": platform.release(),
            "machine": platform.machine(),
            "python": platform.python_version(),
            "boot_s": None if boot is None else int(boot),
            "load": load,
            "cpu_temp_c": _cpu_temp(),
            "mem_total_mb": memory.get("MemTotal"),
            "mem_free_mb": memory.get("MemAvailable"),
            "disk_total_mb": total,
            "disk_free_mb": free,
        },
        "spool": {"files": files, "mb": megabytes, "oldest_s": None if oldest is None else int(oldest)},
        "network": {"server": server_url, "local_address": _local_address(server_url), **link},
        "remote_access": remote_access,
        "instruments": instruments,
        "log": LOG_TAIL.lines()[-200:],
    }


# ------------------------------------------------------------ действия root


class Helper:
    """Просьбы к сценарию с правами root: файл с названием действия в папке requests."""

    def __init__(self, root: Path) -> None:
        self.requests = root / "requests"
        self.results = root / "results"
        self._asked_at = 0.0

    @property
    def installed(self) -> bool:
        return self.requests.is_dir() and os.access(self.requests, os.W_OK)

    def ask(self, name: str) -> None:
        """Положить просьбу: пустой файл с названием действия. Содержимое сценарий не читает."""
        if name not in PRIVILEGED.values():
            raise ValueError(f"неизвестное действие {name}")
        self._asked_at = time.time()
        (self.requests / name).touch()

    async def answer(self, name: str, timeout: float = 30.0) -> tuple[bool, str]:
        """Дождаться ответа сценария: первая строка файла — ok или error, дальше пояснение."""
        path = self.results / name
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            try:
                # Ответ на прошлую такую же просьбу не считается: нужен файл новее самой просьбы.
                fresh = path.stat().st_mtime >= self._asked_at - 1.0
                text = path.read_text().strip() if fresh else ""
            except OSError:
                text = ""
            if text:
                first, _, rest = text.partition("\n")
                return first.strip() == "ok", rest.strip()[:1000]
            await asyncio.sleep(0.2)
        return False, "Служба обслуживания терминала не ответила"

    def remote_active(self) -> bool | None:
        """Открыт ли удалённый доступ — по отметке, которую ведёт сценарий. None — неизвестно."""
        if not self.results.is_dir():
            return None
        try:
            return (self.results / "remote-state").read_text().strip() == "on"
        except OSError:
            return False


# ------------------------------------------------- память о выполненном


class DoneTasks:
    """Номера уже выполненных заданий — на диске.

    Команда считается полученной, когда терминал запросит следующую. Перезапуск и перезагрузка
    этого сделать не успевают, и после запуска терминал получил бы ту же команду снова. Чтобы
    не перезапускаться по кругу, выполненное задание запоминается до того, как оно выполнено.
    """

    def __init__(self, path: Path, keep: int = 50) -> None:
        self.path = path
        self.keep = keep

    def _load(self) -> list[int]:
        try:
            found = json.loads(self.path.read_text())
        except (OSError, ValueError):
            return []
        return [int(item) for item in found if isinstance(item, int)]

    def __contains__(self, task_id: object) -> bool:
        return task_id in self._load()

    def add(self, task_id: int) -> None:
        items = [*self._load(), task_id][-self.keep :]
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(items))
        tmp.replace(self.path)
