"""Настройки терминала: файл TOML, по умолчанию /etc/medosmotr/device.toml."""

from __future__ import annotations

import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

if sys.version_info >= (3, 11):
    import tomllib
else:  # Ubuntu 22.04 идёт с Python 3.10
    import tomli as tomllib

DEFAULT_PATH = Path("/etc/medosmotr/device.toml")


@dataclass
class Config:
    server_url: str
    serial: str
    key: str
    kiosk_host: str = "127.0.0.1"
    kiosk_port: int = 8090
    spool_dir: Path = Path("/var/lib/medosmotr/spool")
    # Модель терминала — попадает в сведения о терминале на сервере.
    model: str = "прототип"
    heartbeat_s: float = 15.0
    # Осмотр без команд от сервера дольше этого срока терминал прерывает сам. Сервер закрывает
    # брошенный осмотр раньше (по умолчанию через 5 минут); это страховка на случай, если
    # команда отмены не дошла.
    exam_idle_timeout_s: float = 420.0
    # Предел одного измерения. Драйверы укладываются сами (тонометр ждёт человека до 150 с);
    # это страховка от зависшего прибора.
    measure_timeout_s: float = 240.0
    # Если рабочий цикл программы не делал шага дольше этого срока, она перезапускается.
    stall_after_s: float = 180.0
    # Папка просьб к службе обслуживания с правами root (см. maintenance.py).
    maint_dir: Path = Path("/var/lib/medosmotr-maint")
    instruments: dict[str, dict[str, Any]] = field(default_factory=dict)
    camera: dict[str, Any] = field(default_factory=dict)
    environment: dict[str, Any] = field(default_factory=dict)
    sim: dict[str, Any] = field(default_factory=dict)


def load(path: Path) -> Config:
    with open(path, "rb") as fh:
        raw = tomllib.load(fh)
    return from_dict(raw)


def from_dict(raw: dict[str, Any]) -> Config:
    server = raw.get("server", {})
    missing = [name for name in ("url", "serial", "key") if not server.get(name)]
    if missing:
        raise ValueError("в разделе [server] не заданы: " + ", ".join(missing))
    kiosk = raw.get("kiosk", {})
    host, _, port = str(kiosk.get("listen", "127.0.0.1:8090")).rpartition(":")
    agent = raw.get("agent", {})
    return Config(
        server_url=str(server["url"]).rstrip("/"),
        serial=str(server["serial"]),
        key=str(server["key"]),
        kiosk_host=host or "127.0.0.1",
        kiosk_port=int(port),
        spool_dir=Path(agent.get("spool_dir", "/var/lib/medosmotr/spool")),
        model=str(agent.get("model", "прототип")),
        heartbeat_s=float(agent.get("heartbeat_s", 15.0)),
        exam_idle_timeout_s=float(agent.get("exam_idle_timeout_s", 420.0)),
        measure_timeout_s=float(agent.get("measure_timeout_s", 240.0)),
        stall_after_s=float(agent.get("stall_after_s", 180.0)),
        maint_dir=Path(agent.get("maint_dir", "/var/lib/medosmotr-maint")),
        instruments=dict(raw.get("instruments", {})),
        camera=dict(raw.get("camera", {})),
        environment=dict(raw.get("environment", {})),
        sim=dict(raw.get("sim", {})),
    )
