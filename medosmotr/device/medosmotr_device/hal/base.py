"""Общий интерфейс приборов.

Агент терминала не знает, какой именно тонометр или алкотестер подключён:
каждый прибор — это драйвер с одним методом measure(). Поменять модель прибора
(например, прототипный на сертифицированный) значит написать один файл-драйвер
и указать его имя в настройках.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

# progress(этап, подсказка человеку, процент или None)
Progress = Callable[[str, str, int | None], Awaitable[None]]


class MeasureError(Exception):
    """Измерение не получилось. message показывается человеку, поэтому — по-русски и по делу."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


class Instrument(ABC):
    kind: str = ""

    def __init__(self, cfg: dict[str, Any]) -> None:
        self.cfg = cfg
        self.driver = str(cfg.get("driver", ""))
        self.model = str(cfg.get("model", ""))
        self.serial = str(cfg.get("serial", ""))
        # Дата окончания поверки, ГГГГ-ММ-ДД. Сервер не пустит осмотр с просроченным прибором.
        until = cfg.get("verified_until")
        self.verified_until: str | None = str(until) if until else None

    def describe(self) -> dict[str, Any]:
        return {
            "kind": self.kind,
            "driver": self.driver,
            "model": self.model,
            "serial": self.serial,
            "verified_until": self.verified_until,
        }

    async def check(self) -> tuple[bool, str]:
        """Прибор на месте и отвечает? Вызывается периодически, должен быть быстрым."""
        return True, ""

    @abstractmethod
    async def measure(self, progress: Progress) -> dict[str, Any]:
        """Выполнить одно измерение и вернуть данные в формате сервера."""


class Camera(ABC):
    def __init__(self, cfg: dict[str, Any]) -> None:
        self.cfg = cfg
        self.driver = str(cfg.get("driver", ""))
        self.model = str(cfg.get("model", ""))
        self.serial = str(cfg.get("serial", ""))

    def describe(self) -> dict[str, Any]:
        return {"kind": "camera", "driver": self.driver, "model": self.model, "serial": self.serial}

    async def check(self) -> tuple[bool, str]:
        return True, ""

    @abstractmethod
    async def start(self, workdir: Path) -> None:
        """Начать запись осмотра."""

    @abstractmethod
    async def snapshot(self) -> bytes | None:
        """Кадр JPEG из идущей записи (для сверки личности) или None."""

    @abstractmethod
    async def stop(self) -> Path | None:
        """Остановить запись. Возвращает готовый файл MP4 или None, если записи нет."""


class Environment(ABC):
    """Датчики самого терминала: условия в помещении и вскрытие корпуса.

    Постановление Правительства № 866 (п. 3 «в», п. 12) требует, чтобы изделие само
    следило за условиями эксплуатации и своей целостностью. Измеряют эти датчики не
    человека, а обстановку вокруг прибора, поэтому поверка им не нужна.
    """

    def __init__(self, cfg: dict[str, Any]) -> None:
        self.cfg = cfg
        self.driver = str(cfg.get("driver", ""))
        self.model = str(cfg.get("model", ""))

    def describe(self) -> dict[str, Any]:
        return {"kind": "environment", "driver": self.driver, "model": self.model, "serial": ""}

    async def check(self) -> tuple[bool, str]:
        return True, ""

    @abstractmethod
    async def read(self) -> dict[str, Any]:
        """Что удалось узнать: ambient_c, humidity_pct, lux, case_closed. Неизвестное не включается."""
