"""Связь со службой systemd, которая следит за программой терминала.

Программа раз в несколько секунд сообщает «я жива». Если сообщения прекратились
(программа зависла, а не упала), systemd сам завершает её и запускает заново —
см. WatchdogSec в deploy/device/medosmotr-device.service.

Протокол — одна датаграмма в сокет из переменной NOTIFY_SOCKET; отдельной
библиотеки для этого не нужно. Без systemd (на стенде, в тестах) функции
ничего не делают.
"""

from __future__ import annotations

import os
import socket


def notify(state: str, wait: float = 0.0) -> bool:
    """Отправить systemd сообщение (READY=1, WATCHDOG=1, STATUS=…). False — не отправлено.

    Отправка не должна останавливать программу: если systemd не успевает читать, сообщение
    «я жива» просто пропускается — следующее уйдёт через несколько секунд. Для редких важных
    сообщений (готова, останавливаюсь) можно подождать, но не дольше wait секунд.
    """
    path = os.environ.get("NOTIFY_SOCKET")
    if not path:
        return False
    if path.startswith("@"):  # «абстрактный» сокет Linux
        path = "\0" + path[1:]
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as sock:
            sock.settimeout(wait)  # 0 — не ждать вовсе
            sock.sendto(state.encode(), path)
    except OSError:
        return False
    return True


def child_env() -> dict[str, str]:
    """Окружение для команд, которые запускает программа: без адреса для сообщений systemd.

    Иначе команда, которая сама умеет сообщать systemd о своём завершении (timedatectl и
    другие из его набора), пишет в сокет службы, и в журнале раз в минуту появляется
    предупреждение о сообщении «не от главного процесса».
    """
    return {key: value for key, value in os.environ.items() if key not in ("NOTIFY_SOCKET", "WATCHDOG_USEC")}


def watchdog_interval(default: float = 10.0) -> float:
    """Как часто слать «я жива»: втрое чаще срока, который назначил systemd (WATCHDOG_USEC).

    Запас нужен, чтобы одна задержавшаяся отметка (медленная карта памяти, занятый процессор)
    не привела к напрасному перезапуску посреди осмотра.
    """
    try:
        usec = int(os.environ.get("WATCHDOG_USEC", "0"))
    except ValueError:
        usec = 0
    if usec <= 0:
        return default
    return max(0.1, min(default, usec / 3_000_000))
