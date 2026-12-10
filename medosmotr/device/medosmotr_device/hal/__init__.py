"""Сборка набора приборов по настройкам терминала."""

from __future__ import annotations

from importlib import import_module
from typing import Any

from ..config import Config
from .base import Camera, Environment, Instrument

# Драйверы подключаются по имени и импортируются только при использовании:
# эмулятору не нужны ни bleak, ни smbus2.
INSTRUMENT_DRIVERS: dict[str, dict[str, str]] = {
    "alcohol": {
        "sim": "medosmotr_device.hal.sim:SimBreathalyzer",
    },
    "blood_pressure": {
        "sim": "medosmotr_device.hal.sim:SimBloodPressure",
        "ble_bp": "medosmotr_device.hal.bp_ble:BleBloodPressure",
    },
    "temperature": {
        "sim": "medosmotr_device.hal.sim:SimThermometer",
        "mlx90614": "medosmotr_device.hal.thermo_mlx90614:Mlx90614",
    },
}

CAMERA_DRIVERS: dict[str, str] = {
    "ffmpeg": "medosmotr_device.hal.camera_ffmpeg:FfmpegCamera",
    "none": "medosmotr_device.hal.camera_ffmpeg:NoCamera",
}

ENVIRONMENT_DRIVERS: dict[str, str] = {
    "none": "medosmotr_device.hal.env_i2c:NoEnvironment",
    "sim": "medosmotr_device.hal.sim:SimEnvironment",
    "i2c": "medosmotr_device.hal.env_i2c:I2cEnvironment",
}

KINDS = tuple(INSTRUMENT_DRIVERS)


def _load(path: str) -> Any:
    module, _, name = path.partition(":")
    return getattr(import_module(module), name)


def build(cfg: Config) -> tuple[dict[str, Instrument], Camera]:
    instruments: dict[str, Instrument] = {}
    for kind in KINDS:
        section = dict(cfg.instruments.get(kind, {}))
        driver = str(section.setdefault("driver", "sim"))
        known = INSTRUMENT_DRIVERS[kind]
        if driver not in known:
            raise ValueError(f"[instruments.{kind}]: неизвестный драйвер «{driver}», есть: {', '.join(sorted(known))}")
        if driver == "sim":
            section = {**cfg.sim, **section}
        instruments[kind] = _load(known[driver])(section)

    camera_cfg = dict(cfg.camera)
    driver = str(camera_cfg.setdefault("driver", "ffmpeg"))
    if driver not in CAMERA_DRIVERS:
        raise ValueError(f"[camera]: неизвестный драйвер «{driver}», есть: {', '.join(sorted(CAMERA_DRIVERS))}")
    return instruments, _load(CAMERA_DRIVERS[driver])(camera_cfg)


def build_environment(cfg: Config) -> Environment:
    """Датчики помещения и корпуса. Без раздела [environment] терминал о них ничего не сообщает."""
    section = dict(cfg.environment)
    driver = str(section.setdefault("driver", "none"))
    if driver not in ENVIRONMENT_DRIVERS:
        raise ValueError(
            f"[environment]: неизвестный драйвер «{driver}», есть: {', '.join(sorted(ENVIRONMENT_DRIVERS))}"
        )
    return _load(ENVIRONMENT_DRIVERS[driver])(section)
