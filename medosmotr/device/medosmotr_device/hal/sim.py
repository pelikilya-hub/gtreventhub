"""Эмуляторы приборов: позволяют разрабатывать и проверять всё ПО без железа.

Сценарий задаётся в настройках:

    [sim]
    scenario = "normal"   # normal | alcohol | hypertension | after_rest | fever | fail_once
    speed = 1.0           # 0.05 — почти мгновенно (для тестов)
"""

from __future__ import annotations

import asyncio
import random
import time
from typing import Any

from .base import Environment, Instrument, MeasureError, Progress


class _Sim(Instrument):
    def __init__(self, cfg: dict[str, Any]) -> None:
        super().__init__(cfg)
        self.scenario = str(cfg.get("scenario", "normal"))
        self.speed = float(cfg.get("speed", 1.0))
        self._rng = random.Random(cfg.get("seed"))
        self._calls = 0
        self.model = self.model or "Эмулятор"
        self.serial = self.serial or "SIM-0001"

    async def _pause(self, seconds: float) -> None:
        await asyncio.sleep(seconds * self.speed)

    def _maybe_fail(self) -> None:
        self._calls += 1
        if self.scenario == "fail_once" and self._calls == 1:
            raise MeasureError("sim_failure", "Измерение не удалось, попробуйте ещё раз")


class SimBreathalyzer(_Sim):
    kind = "alcohol"

    async def measure(self, progress: Progress) -> dict[str, Any]:
        await progress("prepare", "Прибор готовится", 5)
        await self._pause(1.0)
        await progress("blow", "Дуйте в мундштук ровно, до звукового сигнала", 30)
        await self._pause(3.0)
        self._maybe_fail()
        await progress("analyze", "Идёт анализ", 80)
        await self._pause(1.5)
        value = round(self._rng.uniform(0.25, 0.60), 2) if self.scenario == "alcohol" else 0.0
        return {"mg_per_l": value}


class SimBloodPressure(_Sim):
    kind = "blood_pressure"
    _measured_at: float | None = None

    async def measure(self, progress: Progress) -> dict[str, Any]:
        await progress("prepare", "Наденьте манжету, сядьте ровно, не разговаривайте", 5)
        await self._pause(1.5)
        for percent in (25, 45, 65):
            await progress("inflate", "Идёт измерение, не двигайтесь", percent)
            await self._pause(1.2)
        self._maybe_fail()
        await progress("deflate", "Почти готово", 90)
        await self._pause(1.0)
        # «after_rest» — человек пришёл быстрым шагом: первое измерение завышено, повторное
        # после отдыха в норме. «Первое» — если предыдущее было давно (другой посетитель).
        now = time.monotonic()
        rushed = self.scenario == "after_rest" and (self._measured_at is None or now - self._measured_at > 900)
        self._measured_at = now
        if self.scenario == "hypertension" or rushed:
            systolic, diastolic, pulse = (
                self._rng.randint(158, 176),
                self._rng.randint(96, 106),
                self._rng.randint(88, 104),
            )
        else:
            systolic, diastolic, pulse = (
                self._rng.randint(112, 132),
                self._rng.randint(70, 84),
                self._rng.randint(60, 80),
            )
        return {"systolic": systolic, "diastolic": diastolic, "pulse": pulse, "irregular_pulse": False}


class SimThermometer(_Sim):
    kind = "temperature"

    async def measure(self, progress: Progress) -> dict[str, Any]:
        await progress("aim", "Поднесите лоб к датчику на 3–5 см", 20)
        await self._pause(1.5)
        self._maybe_fail()
        await progress("read", "Измеряем", 70)
        await self._pause(1.0)
        low, high = (37.6, 38.4) if self.scenario == "fever" else (36.3, 36.8)
        return {"celsius": round(self._rng.uniform(low, high), 1)}


class SimEnvironment(Environment):
    """Обычная комната. Значения можно подменить в настройках — например, проверить отказ при вскрытом корпусе.

    [environment]
    driver = "sim"
    ambient_c = 22.5
    humidity_pct = 45
    lux = 420
    case_closed = true
    """

    def __init__(self, cfg: dict[str, Any]) -> None:
        super().__init__(cfg)
        self.model = self.model or "Эмулятор"

    async def read(self) -> dict[str, Any]:
        return {
            "ambient_c": float(self.cfg.get("ambient_c", 22.5)),
            "humidity_pct": float(self.cfg.get("humidity_pct", 45.0)),
            "lux": float(self.cfg.get("lux", 420.0)),
            "case_closed": bool(self.cfg.get("case_closed", True)),
        }
