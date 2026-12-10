"""Уведомления для долгих запросов (long-poll).

Клиент спрашивает «что изменилось после версии N» и ждёт до 25 секунд. Внутри
процесса его будит Hub. Между процессами сообщение переносит PostgreSQL
(см. fanout.py), а на случай обрыва этой связи страхует периодическая
перепроверка базы. Отдельной шины нет, сервер остаётся без состояния.
"""

from __future__ import annotations

import asyncio
import time
from collections import defaultdict
from collections.abc import Awaitable, Callable
from typing import TypeVar

T = TypeVar("T")


class Hub:
    def __init__(self) -> None:
        self._waiters: dict[str, set[asyncio.Future[None]]] = defaultdict(set)

    def subscribe(self, channel: str) -> asyncio.Future[None]:
        fut: asyncio.Future[None] = asyncio.get_running_loop().create_future()
        self._waiters[channel].add(fut)
        return fut

    def unsubscribe(self, channel: str, fut: asyncio.Future[None]) -> None:
        waiters = self._waiters.get(channel)
        if waiters is None:
            return
        waiters.discard(fut)
        if not waiters:
            self._waiters.pop(channel, None)

    def notify(self, *channels: str) -> None:
        for channel in set(channels):
            for fut in self._waiters.pop(channel, ()):
                if not fut.done():
                    fut.set_result(None)

    def notify_all(self) -> None:
        """Разбудить всех: каждый перечитает базу и решит сам, изменилось ли что-то для него."""
        waiters, self._waiters = self._waiters, defaultdict(set)
        for futures in waiters.values():
            for fut in futures:
                if not fut.done():
                    fut.set_result(None)


async def long_poll(
    hub: Hub,
    channel: str,
    fetch: Callable[[], Awaitable[T]],
    changed: Callable[[T], bool],
    max_wait: float,
    recheck: Callable[[], float],
    gone: Callable[[], Awaitable[bool]] | None = None,
) -> T:
    """Вернуть свежее значение, как только оно изменится, либо по истечении max_wait.

    Подписка оформляется ДО чтения базы: событие, случившееся между чтением и
    ожиданием, не теряется. recheck — через сколько секунд перечитать базу, даже
    если никто не разбудил; спрашивается на каждом круге, потому что зависит от
    того, жива ли сейчас связь между процессами. gone — проверка «клиент
    отключился»: ждать ради ушедшего клиента незачем.
    """
    deadline = time.monotonic() + max(0.0, max_wait)
    while True:
        fut = hub.subscribe(channel)
        try:
            value = await fetch()
            remaining = deadline - time.monotonic()
            if changed(value) or remaining <= 0:
                return value
            if gone is not None and await gone():
                return value
            try:
                await asyncio.wait_for(asyncio.shield(fut), timeout=min(recheck(), remaining))
            except asyncio.TimeoutError:
                pass
        finally:
            hub.unsubscribe(channel, fut)
