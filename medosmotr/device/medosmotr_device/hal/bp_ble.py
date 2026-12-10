"""Тонометр с Bluetooth LE по стандартному профилю Blood Pressure (служба 0x1810).

Так работают, например, A&D UA-651BLE и ряд других бытовых тонометров: человек
нажимает START на приборе, после измерения прибор сам выходит на связь и
передаёт результат. Запустить измерение с компьютера такие приборы не дают.

Разбор пакета сделан по спецификации Bluetooth и покрыт тестами. Сам обмен с
прибором НА РЕАЛЬНОМ ЖЕЛЕЗЕ ЕЩЁ НЕ ПРОВЕРЯЛСЯ — это первая задача при сборке
прототипа. Перед первым использованием прибор нужно один раз спарить с
терминалом (bluetoothctl pair <адрес>).

    [instruments.blood_pressure]
    driver = "ble_bp"
    address = "AA:BB:CC:DD:EE:FF"
    model = "A&D UA-651BLE"
    serial = "5210500123"

Нужна библиотека bleak: pip install "medosmotr-device[ble]".
"""

from __future__ import annotations

import asyncio
import math
import time
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from .base import Instrument, MeasureError, Progress

BLOOD_PRESSURE_MEASUREMENT = "00002a35-0000-1000-8000-00805f9b34fb"

KPA_TO_MMHG = 7.50062

_SFLOAT_SPECIAL = {0x07FF, 0x0800, 0x07FE, 0x0802, 0x0801}  # NaN, NRes, +INF, -INF, резерв


def sfloat(raw: int) -> float:
    """16-битное число IEEE 11073: 12 бит мантиссы и 4 бита десятичного порядка, оба со знаком."""
    if raw in _SFLOAT_SPECIAL:
        return math.nan
    mantissa = raw & 0x0FFF
    if mantissa >= 0x0800:
        mantissa -= 0x1000
    exponent = raw >> 12
    if exponent >= 0x8:
        exponent -= 0x10
    return mantissa * 10.0**exponent


@dataclass(frozen=True)
class BpRecord:
    systolic: float
    diastolic: float
    pulse: float | None
    timestamp: datetime | None
    user_id: int | None
    body_movement: bool
    cuff_loose: bool
    irregular_pulse: bool
    improper_position: bool


def parse_measurement(data: bytes) -> BpRecord:
    """Разобрать характеристику Blood Pressure Measurement (0x2A35)."""
    if len(data) < 7:
        raise ValueError("пакет короче 7 байт")
    flags = data[0]
    in_kpa = bool(flags & 0x01)
    scale = KPA_TO_MMHG if in_kpa else 1.0
    systolic = sfloat(int.from_bytes(data[1:3], "little")) * scale
    diastolic = sfloat(int.from_bytes(data[3:5], "little")) * scale
    pos = 7  # байты 5–6 — среднее давление, оно нам не нужно

    timestamp = None
    if flags & 0x02:
        if len(data) < pos + 7:
            raise ValueError("обрезана отметка времени")
        year = int.from_bytes(data[pos : pos + 2], "little")
        month, day, hour, minute, second = data[pos + 2 : pos + 7]
        try:
            timestamp = datetime(year, month, day, hour, minute, second)
        except ValueError:
            timestamp = None  # часы прибора не выставлены
        pos += 7

    pulse = None
    if flags & 0x04:
        if len(data) < pos + 2:
            raise ValueError("обрезан пульс")
        pulse = sfloat(int.from_bytes(data[pos : pos + 2], "little"))
        pos += 2

    user_id = None
    if flags & 0x08:
        if len(data) < pos + 1:
            raise ValueError("обрезан номер пользователя")
        user_id = data[pos]
        pos += 1

    status = 0
    if flags & 0x10:
        if len(data) < pos + 2:
            raise ValueError("обрезано состояние измерения")
        status = int.from_bytes(data[pos : pos + 2], "little")

    return BpRecord(
        systolic=systolic,
        diastolic=diastolic,
        pulse=pulse,
        timestamp=timestamp,
        user_id=user_id,
        body_movement=bool(status & 0x01),
        cuff_loose=bool(status & 0x02),
        irregular_pulse=bool(status & 0x04),
        improper_position=bool(status & 0x20),
    )


def record_to_result(record: BpRecord) -> dict[str, Any]:
    """Перевести запись прибора в формат сервера либо объяснить человеку, что не так."""
    if math.isnan(record.systolic) or math.isnan(record.diastolic):
        raise MeasureError("bp_error", "Тонометр не смог измерить давление. Поправьте манжету и повторите")
    if record.pulse is None or math.isnan(record.pulse):
        raise MeasureError("bp_no_pulse", "Тонометр не определил пульс. Повторите измерение")
    if record.body_movement:
        raise MeasureError("bp_movement", "Вы двигались во время измерения. Сядьте спокойно и повторите")
    if record.cuff_loose:
        raise MeasureError("bp_cuff", "Манжета надета слишком свободно. Затяните её и повторите")
    return {
        "systolic": round(record.systolic),
        "diastolic": round(record.diastolic),
        "pulse": round(record.pulse),
        "irregular_pulse": record.irregular_pulse,
    }


def pick_latest(records: list[BpRecord]) -> BpRecord | None:
    """Прибор может прислать несколько накопленных записей — нужна самая свежая."""
    if not records:
        return None
    dated = [r for r in records if r.timestamp is not None]
    if len(dated) == len(records):
        return max(dated, key=lambda r: r.timestamp)  # type: ignore[arg-type, return-value]
    return records[-1]


class BleBloodPressure(Instrument):
    kind = "blood_pressure"

    def __init__(self, cfg: dict[str, Any]) -> None:
        super().__init__(cfg)
        self.address = str(cfg.get("address", ""))
        self.timeout_s = float(cfg.get("timeout_s", 150))

    async def check(self) -> tuple[bool, str]:
        if not self.address:
            return False, "не задан Bluetooth-адрес тонометра"
        try:
            import bleak  # noqa: F401
        except ImportError:
            return False, "не установлена библиотека bleak"
        # Сам тонометр спит до измерения, поэтому проверить его заранее нельзя.
        return True, ""

    async def measure(self, progress: Progress) -> dict[str, Any]:
        from bleak import BleakClient, BleakScanner
        from bleak.exc import BleakError

        await progress("prepare", "Наденьте манжету и нажмите кнопку START на тонометре", 5)
        deadline = time.monotonic() + self.timeout_s
        announced_wait = False
        while time.monotonic() < deadline:
            device = await BleakScanner.find_device_by_address(
                self.address, timeout=min(10.0, max(1.0, deadline - time.monotonic()))
            )
            if device is None:
                if not announced_wait:
                    await progress("wait", "Идёт измерение, не двигайтесь и не разговаривайте", 40)
                    announced_wait = True
                continue
            await progress("transfer", "Получаем результат с тонометра", 85)
            records: list[BpRecord] = []

            def on_data(_sender: Any, data: bytearray, sink: list[BpRecord] = records) -> None:
                try:
                    sink.append(parse_measurement(bytes(data)))
                except ValueError:
                    pass

            try:
                async with BleakClient(device, timeout=15.0) as client:
                    await client.start_notify(BLOOD_PRESSURE_MEASUREMENT, on_data)
                    # Прибор отдаёт записи пачкой сразу после подключения.
                    quiet = 0
                    while quiet < 4 and time.monotonic() < deadline:
                        before = len(records)
                        await asyncio.sleep(0.5)
                        quiet = quiet + 1 if len(records) == before else 0
            except (BleakError, asyncio.TimeoutError):
                continue
            latest = pick_latest(records)
            if latest is not None:
                return record_to_result(latest)
        raise MeasureError("bp_timeout", "Тонометр не передал результат. Нажмите START и повторите измерение")
