"""Бесконтактный ИК-термометр на датчике Melexis MLX90614 (шина I2C/SMBus).

Датчик подключается четырьмя проводами (3,3 В, GND, SDA, SCL) к мосту USB – I2C:
у платы ТВ-приставки своих выводов I2C нет. Медицинскую точность (±0,2 °C в диапазоне 36–38 °C) дают
только исполнения с буквой D в обозначении, например MLX90614ESF-DCI.

ВАЖНО. Датчик измеряет температуру кожи лба, а она на 1–3 °C ниже температуры
тела и зависит от температуры в помещении. Поправка offset_c подбирается
сравнением с эталонным медицинским термометром на нескольких людях. Без этой
калибровки показания годятся только для отладки ПО.

    [instruments.temperature]
    driver = "mlx90614"
    bus = "MCP2221"    # название шины из i2cdetect -l (мост USB) или её номер
    address = 0x5A
    offset_c = 0.0

Нужна библиотека smbus2: pip install "medosmotr-device[i2c]".
"""

from __future__ import annotations

import asyncio
import statistics
import time
from typing import Any

from .base import Instrument, MeasureError, Progress
from .lookup import i2c_bus_number

RAM_AMBIENT = 0x06
RAM_OBJECT = 0x07

# Кожа лба живого человека на расстоянии 3–5 см.
SKIN_MIN_C = 30.0
SKIN_MAX_C = 42.5


def raw_to_celsius(raw: int) -> float:
    """Регистр температуры: шаг 0,02 К; старший бит — признак ошибки датчика."""
    if raw & 0x8000:
        raise ValueError("датчик сообщил об ошибке измерения")
    return raw * 0.02 - 273.15


def stable_reading(samples: list[float], window: int = 8, spread: float = 0.2) -> float | None:
    """Медиана последних отсчётов, если они укладываются в узкий разброс и похожи на кожу человека."""
    if len(samples) < window:
        return None
    tail = samples[-window:]
    if min(tail) < SKIN_MIN_C or max(tail) > SKIN_MAX_C:
        return None
    if max(tail) - min(tail) > spread:
        return None
    return statistics.median(tail)


class Mlx90614(Instrument):
    kind = "temperature"

    def __init__(self, cfg: dict[str, Any]) -> None:
        super().__init__(cfg)
        self.bus = cfg.get("bus", 1)
        self.address = int(cfg.get("address", 0x5A))
        self.offset_c = float(cfg.get("offset_c", 0.0))
        self.timeout_s = float(cfg.get("timeout_s", 20))
        self._bus: Any = None

    def _open(self) -> Any:
        if self._bus is None:
            from smbus2 import SMBus

            self._bus = SMBus(i2c_bus_number(self.bus))
        return self._bus

    def _read(self, register: int) -> float:
        return raw_to_celsius(self._open().read_word_data(self.address, register))

    async def check(self) -> tuple[bool, str]:
        try:
            ambient = await asyncio.to_thread(self._read, RAM_AMBIENT)
        except ImportError:
            return False, "не установлена библиотека smbus2"
        except (OSError, ValueError) as exc:
            self._bus = None
            return False, f"датчик не отвечает: {exc}"
        if not -10 <= ambient <= 60:
            return False, f"неправдоподобная температура корпуса датчика: {ambient:.1f} °C"
        return True, ""

    async def measure(self, progress: Progress) -> dict[str, Any]:
        await progress("aim", "Поднесите лоб к датчику на 3–5 см и не двигайтесь", 10)
        samples: list[float] = []
        deadline = time.monotonic() + self.timeout_s
        announced = False
        while time.monotonic() < deadline:
            try:
                value = await asyncio.to_thread(self._read, RAM_OBJECT)
            except (OSError, ValueError) as exc:
                self._bus = None
                raise MeasureError("thermo_fault", "Термометр не отвечает. Сообщите ответственному") from exc
            samples.append(value)
            if not announced and SKIN_MIN_C <= value <= SKIN_MAX_C:
                await progress("read", "Измеряем, не двигайтесь", 60)
                announced = True
            skin = stable_reading(samples)
            if skin is not None:
                ambient = await asyncio.to_thread(self._read, RAM_AMBIENT)
                return {
                    "celsius": round(skin + self.offset_c, 1),
                    "skin_celsius": round(skin, 2),
                    "ambient_celsius": round(ambient, 1),
                }
            await asyncio.sleep(0.1)
        raise MeasureError("thermo_timeout", "Не удалось измерить температуру. Поднесите лоб ближе к датчику")
