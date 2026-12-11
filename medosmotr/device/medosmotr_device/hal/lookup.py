"""Поиск шины I2C и микросхемы GPIO по названию, а не по номеру.

У приставки нет своих выводов I2C и GPIO — датчики и концевик корпуса подключены через
мост USB (MCP2221A или CP2112). Номер шины и номер микросхемы GPIO такому мосту назначает
ядро в момент подключения: после перезагрузки или перестановки в другой порт они могут
стать другими. Название не меняется — его и стоит писать в настройках:

    bus = "MCP2221"                                                  # часть строки из i2cdetect -l
    case_switch_cmd = ["gpioget", "{gpiochip:mcp2221_gpio}", "0"]    # название из gpiodetect

Поиск по названию покрыт тестами на подставных данных.
НА РЕАЛЬНОМ ЖЕЛЕЗЕ ЕЩЁ НЕ ПРОВЕРЯЛОСЬ.
"""

from __future__ import annotations

import fcntl
import os
import re
from collections.abc import Callable
from pathlib import Path

I2C_ROOT = Path("/sys/bus/i2c/devices")
GPIO_ROOT = Path("/dev")

# _IOR(0xB4, 0x01, struct gpiochip_info): name[32], label[32], число линий (u32) — 68 байт.
GPIO_GET_CHIPINFO_IOCTL = 0x8044B401
CHIPINFO_SIZE = 68

CHIP_TOKEN = re.compile(r"\{gpiochip:([^{}]+)\}")


def i2c_bus_number(bus: int | str, root: Path = I2C_ROOT) -> int:
    """Номер шины I2C. Число — как есть; строка — часть названия адаптера, как в `i2cdetect -l`."""
    text = str(bus).strip()
    if text.isdigit():
        return int(text)
    found: list[int] = []
    for entry in sorted(root.glob("i2c-*")):
        number = entry.name[len("i2c-") :]
        if not number.isdigit():
            continue
        try:
            name = (entry / "name").read_text(errors="replace").strip()
        except OSError:
            continue
        if text.lower() in name.lower():
            found.append(int(number))
    if not found:
        raise FileNotFoundError(f"шина I2C с названием «{text}» не найдена — мост не подключён?")
    if len(found) > 1:
        raise OSError(f"название «{text}» подходит нескольким шинам I2C: {found} — уточните его")
    return found[0]


def gpio_chip_label(path: Path) -> str:
    """Название микросхемы GPIO — то, что `gpiodetect` печатает в квадратных скобках."""
    fd = os.open(path, os.O_RDONLY | os.O_CLOEXEC)
    try:
        info = fcntl.ioctl(fd, GPIO_GET_CHIPINFO_IOCTL, bytes(CHIPINFO_SIZE))
    finally:
        os.close(fd)
    return info[32:64].split(b"\0", 1)[0].decode(errors="replace")


def gpio_chip_name(
    label: str,
    root: Path = GPIO_ROOT,
    read_label: Callable[[Path], str] = gpio_chip_label,
) -> str:
    """Имя устройства (gpiochipN) микросхемы GPIO с данным названием."""
    found: list[str] = []
    for path in sorted(root.glob("gpiochip*")):
        try:
            if read_label(path) == label:
                found.append(path.name)
        except OSError:
            continue
    if not found:
        raise FileNotFoundError(f"микросхема GPIO «{label}» не найдена — мост не подключён?")
    if len(found) > 1:
        raise OSError(f"название «{label}» носят несколько микросхем GPIO: {found}")
    return found[0]


def expand_command(cmd: list[str], chip_name: Callable[[str], str] = gpio_chip_name) -> list[str]:
    """Подставить в команду имя устройства вместо «{gpiochip:название}»."""
    out: list[str] = []
    for arg in cmd:
        token = CHIP_TOKEN.fullmatch(arg)
        out.append(chip_name(token.group(1)) if token else arg)
    return out
