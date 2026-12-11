"""Датчики помещения на шине I2C и концевой выключатель корпуса.

  * SHT31 (Sensirion) — температура и влажность воздуха;
  * BH1750 (ROHM) — освещённость;
  * концевик корпуса — любой вход, состояние которого печатает заданная команда.

Разбор ответов датчиков сделан по их описаниям и покрыт тестами. Сам обмен
НА РЕАЛЬНОМ ЖЕЛЕЗЕ ЕЩЁ НЕ ПРОВЕРЯЛСЯ.

    [environment]
    driver = "i2c"
    bus = "MCP2221"            # название шины из i2cdetect -l (мост USB) или её номер
    sht31 = 0x44               # адрес датчика; 0 — датчика нет
    bh1750 = 0x23
    # Команда печатает 0 или 1. Пример для утилит libgpiod 1.x (пакет gpiod): концевик
    # между выводом G0 моста и «землёй». «{gpiochip:название}» программа сама заменяет
    # на имя устройства — у моста USB его номер от запуска к запуску может меняться.
    case_switch_cmd = ["gpioget", "{gpiochip:mcp2221_gpio}", "0"]
    case_closed_value = "0"    # что печатает команда, когда корпус закрыт

Нужна библиотека smbus2: pip install "medosmotr-device[i2c]".
"""

from __future__ import annotations

import asyncio
import time
from typing import Any

from .base import Environment
from .lookup import expand_command, i2c_bus_number

SHT31_SINGLE_SHOT = (0x24, 0x00)  # одно измерение, высокая повторяемость, без удержания SCL
BH1750_POWER_ON = 0x01
BH1750_ONE_TIME_HIGH_RES = 0x20


def crc8(data: bytes) -> int:
    """Контрольная сумма датчиков Sensirion: многочлен 0x31, начальное значение 0xFF."""
    crc = 0xFF
    for byte in data:
        crc ^= byte
        for _ in range(8):
            crc = ((crc << 1) ^ 0x31) & 0xFF if crc & 0x80 else (crc << 1) & 0xFF
    return crc


def sht31_decode(data: bytes) -> tuple[float, float]:
    """Шесть байт ответа SHT31 → (температура воздуха, °C; относительная влажность, %)."""
    if len(data) != 6:
        raise ValueError("ответ SHT31 должен быть длиной 6 байт")
    if crc8(data[0:2]) != data[2] or crc8(data[3:5]) != data[5]:
        raise ValueError("не сошлась контрольная сумма SHT31")
    raw_t = int.from_bytes(data[0:2], "big")
    raw_h = int.from_bytes(data[3:5], "big")
    return -45.0 + 175.0 * raw_t / 65535.0, 100.0 * raw_h / 65535.0


def bh1750_lux(data: bytes) -> float:
    """Два байта ответа BH1750 в режиме высокого разрешения → люксы."""
    if len(data) != 2:
        raise ValueError("ответ BH1750 должен быть длиной 2 байта")
    return int.from_bytes(data, "big") / 1.2


def parse_switch(output: str, closed_value: str) -> bool | None:
    """Вывод команды концевика → закрыт ли корпус. None — вывод непонятен."""
    text = output.strip()
    if text not in ("0", "1"):
        return None
    return text == closed_value


class I2cEnvironment(Environment):
    def __init__(self, cfg: dict[str, Any]) -> None:
        super().__init__(cfg)
        self.bus = cfg.get("bus", 1)
        self.sht31 = int(cfg.get("sht31", 0x44))
        self.bh1750 = int(cfg.get("bh1750", 0x23))
        self.switch_cmd = [str(a) for a in cfg.get("case_switch_cmd", [])]
        self.closed_value = str(cfg.get("case_closed_value", "0"))
        self.model = self.model or "SHT31 + BH1750"
        self._bus: Any = None

    def _open(self) -> Any:
        if self._bus is None:
            from smbus2 import SMBus

            self._bus = SMBus(i2c_bus_number(self.bus))
        return self._bus

    def _read_block(self, address: int, length: int) -> bytes:
        from smbus2 import i2c_msg

        message = i2c_msg.read(address, length)
        self._open().i2c_rdwr(message)
        return bytes(list(message))

    def _read_sht31(self) -> tuple[float, float]:
        self._open().write_i2c_block_data(self.sht31, SHT31_SINGLE_SHOT[0], [SHT31_SINGLE_SHOT[1]])
        time.sleep(0.02)  # измерение длится до 15 мс
        return sht31_decode(self._read_block(self.sht31, 6))

    def _read_bh1750(self) -> float:
        bus = self._open()
        bus.write_byte(self.bh1750, BH1750_POWER_ON)
        bus.write_byte(self.bh1750, BH1750_ONE_TIME_HIGH_RES)
        time.sleep(0.2)  # измерение длится до 180 мс
        return bh1750_lux(self._read_block(self.bh1750, 2))

    async def _switch(self) -> bool | None:
        if not self.switch_cmd:
            return None
        try:
            proc = await asyncio.create_subprocess_exec(
                *expand_command(self.switch_cmd), stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL
            )
        except OSError:
            return None
        try:
            out, _ = await asyncio.wait_for(proc.communicate(), timeout=5)
        except asyncio.TimeoutError:
            proc.kill()
            await proc.wait()
            return None
        if proc.returncode != 0:
            return None
        return parse_switch(out.decode(errors="replace"), self.closed_value)

    async def read(self) -> dict[str, Any]:
        found: dict[str, Any] = {}
        if self.sht31:
            try:
                ambient, humidity = await asyncio.to_thread(self._read_sht31)
                found["ambient_c"] = round(ambient, 1)
                found["humidity_pct"] = round(humidity, 1)
            except (ImportError, OSError, ValueError):
                self._bus = None
        if self.bh1750:
            try:
                found["lux"] = round(await asyncio.to_thread(self._read_bh1750), 1)
            except (ImportError, OSError, ValueError):
                self._bus = None
        closed = await self._switch()
        if closed is not None:
            found["case_closed"] = closed
        return found

    async def check(self) -> tuple[bool, str]:
        values = await self.read()
        silent = []
        if self.sht31 and "ambient_c" not in values:
            silent.append("датчик температуры и влажности")
        if self.bh1750 and "lux" not in values:
            silent.append("датчик освещённости")
        if self.switch_cmd and "case_closed" not in values:
            silent.append("датчик вскрытия корпуса")
        if silent:
            return False, "не отвечает: " + ", ".join(silent)
        return True, ""


class NoEnvironment(Environment):
    """Датчиков нет: терминал ничего не сообщает об условиях в помещении."""

    async def read(self) -> dict[str, Any]:
        return {}
