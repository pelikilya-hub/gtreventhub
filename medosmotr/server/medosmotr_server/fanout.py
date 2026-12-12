"""Оповещения между процессами сервера через LISTEN/NOTIFY PostgreSQL.

Долгий запрос терминала может висеть в одном процессе, а команду для него
создаёт другой. Чтобы терминал не ждал очередной перепроверки базы, процесс,
меняющий данные, внутри своей транзакции вызывает pg_notify: PostgreSQL сам
разошлёт сообщение всем слушающим процессам в момент фиксации — не раньше и
только если транзакция состоялась. Отдельная шина сообщений не нужна.

Слушатель — одно постоянное соединение на процесс. Если оно рвётся, сервер
продолжает работать на перепроверке базы (longpoll_db_recheck_s), а после
восстановления связи будит всех ждущих разом — пропущенное не теряется.
"""

from __future__ import annotations

import asyncio
import logging
import secrets
from typing import Any

import asyncpg
from sqlalchemy import ARRAY, Text, bindparam, text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession

from .hub import Hub

log = logging.getLogger("medosmotr.fanout")

PG_CHANNEL = "medosmotr_hub"
# Полезная нагрузка NOTIFY ограничена 8000 байт; наши имена каналов — десятки символов.
_NOTIFY = text(f"SELECT pg_notify('{PG_CHANNEL}', item) FROM unnest(:items) AS item").bindparams(
    bindparam("items", type_=ARRAY(Text))
)


def is_postgres(database_url: str) -> bool:
    return make_url(database_url).get_backend_name() == "postgresql"


class PgFanout:
    def __init__(self, database_url: str, hub: Hub, ping_s: float = 30.0, retry_s: float = 2.0) -> None:
        self.hub = hub
        # Метка процесса: свои же сообщения, вернувшиеся от PostgreSQL, пропускаем —
        # местных ждущих этот процесс уже разбудил сам.
        self.origin = secrets.token_hex(6)
        self.connected = False
        self.ping_s = ping_s
        self.retry_s = retry_s
        url = make_url(database_url)
        connect: dict[str, Any] = {
            "host": url.host,
            "port": url.port,
            "user": url.username,
            "password": url.password,
            "database": url.database,
            "ssl": url.query.get("ssl"),
        }
        self._connect = {key: value for key, value in connect.items() if value is not None}
        # По этому имени соединение видно в pg_stat_activity.
        self._connect["server_settings"] = {"application_name": f"medosmotr-fanout-{self.origin}"}

    async def publish(self, session: AsyncSession, channels: list[str]) -> None:
        """Вызывается внутри транзакции, перед её фиксацией."""
        items = [f"{self.origin} {name}" for name in sorted(set(channels))]
        await session.execute(_NOTIFY, {"items": items})

    def _on_notify(self, _conn: object, _pid: int, _channel: str, payload: str) -> None:
        origin, _, name = payload.partition(" ")
        if name and origin != self.origin:
            self.hub.notify(name)

    async def run(self) -> None:
        """Слушать, пока задачу не отменят. Обрывы связи переживаются переподключением."""
        while True:
            try:
                await self._listen()
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # noqa: BLE001 — любая ошибка связи лечится переподключением
                log.warning("оповещения между процессами: нет связи с PostgreSQL (%s), переподключаюсь", exc)
            await asyncio.sleep(self.retry_s)

    async def _listen(self) -> None:
        """Одно соединение от установления до обрыва. Возвращается только исключением."""
        conn = await asyncpg.connect(**self._connect, timeout=10)
        lost = asyncio.Event()
        conn.add_termination_listener(lambda _conn: lost.set())
        try:
            await conn.add_listener(PG_CHANNEL, self._on_notify)
            self.connected = True
            # Пока связи не было, сообщения могли пройти мимо: пусть все ждущие перечитают базу.
            self.hub.notify_all()
            log.info("оповещения между процессами: слушаю PostgreSQL")
            while True:
                try:
                    await asyncio.wait_for(lost.wait(), timeout=self.ping_s)
                except asyncio.TimeoutError:
                    # Тихо умершее соединение само о себе не сообщит — проверяем его запросом.
                    await conn.execute("SELECT 1", timeout=10)
                    continue
                raise ConnectionError("соединение закрыто")
        finally:
            if self.connected:
                self.connected = False
                # Ждущие рассчитывали на нас и перечитывали базу редко — пусть перейдут на частую проверку.
                self.hub.notify_all()
            if not conn.is_closed():
                try:
                    await asyncio.wait_for(conn.close(), timeout=5)
                except Exception:  # noqa: BLE001 — соединение и так закрываем
                    conn.terminate()
