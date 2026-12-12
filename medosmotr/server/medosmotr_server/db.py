"""Подключение к базе и единица работы (транзакция + уведомления после фиксации)."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine

if TYPE_CHECKING:
    from .config import Settings
    from .fanout import PgFanout
    from .hub import Hub
    from .signature import SignatureVerifier
    from .storage import MediaStorage


def make_engine(url: str) -> AsyncEngine:
    if url.startswith("sqlite"):
        engine = create_async_engine(url, connect_args={"timeout": 30})

        # SQLite по умолчанию начинает транзакцию «лениво», и два писателя,
        # начавшие с чтения, упираются друг в друга с ошибкой «database is locked».
        # BEGIN IMMEDIATE ставит их в очередь сразу. Для разработки и тестов этого хватает.
        @event.listens_for(engine.sync_engine, "connect")
        def _on_connect(dbapi_conn, _record):  # noqa: ANN001
            dbapi_conn.isolation_level = None
            cur = dbapi_conn.cursor()
            cur.execute("PRAGMA journal_mode=WAL")
            cur.execute("PRAGMA foreign_keys=ON")
            cur.execute("PRAGMA busy_timeout=30000")
            cur.close()

        @event.listens_for(engine.sync_engine, "begin")
        def _on_begin(conn):  # noqa: ANN001
            conn.exec_driver_sql("BEGIN IMMEDIATE")

        return engine
    return create_async_engine(url, pool_size=20, max_overflow=30, pool_pre_ping=True)


@dataclass
class Ctx:
    """Контекст одной транзакции. Каналы уведомлений копятся и уходят только после commit."""

    session: AsyncSession
    settings: Settings
    storage: MediaStorage
    verifier: SignatureVerifier | None = None
    channels: list[str] = field(default_factory=list)

    def notify(self, *channels: str) -> None:
        self.channels.extend(channels)


@dataclass
class Runtime:
    settings: Settings
    engine: AsyncEngine
    sessionmaker: async_sessionmaker[AsyncSession]
    hub: Hub
    storage: MediaStorage
    verifier: SignatureVerifier | None = None
    # Оповещения между процессами сервера. Есть только на PostgreSQL.
    fanout: PgFanout | None = None

    @property
    def recheck_s(self) -> float:
        """Как часто долгий запрос сам перечитывает базу.

        Пока сообщения между процессами доставляет PostgreSQL, перепроверка — лишь
        страховка, и частить незачем. Без этой связи она единственный способ
        узнать о событии из соседнего процесса.
        """
        if self.fanout is not None and self.fanout.connected:
            return self.settings.longpoll_idle_recheck_s
        return self.settings.longpoll_db_recheck_s

    @property
    def signing_mode(self) -> str:
        """Как на этом сервере подписывается заключение: dev — заглушка, cades — УКЭП, unavailable — никак."""
        if self.settings.dev_mode:
            return "dev"
        return "cades" if self.verifier is not None else "unavailable"

    @asynccontextmanager
    async def uow(self) -> AsyncIterator[Ctx]:
        """Транзакция: commit при выходе без ошибки, затем — уведомление ждущих клиентов."""
        async with self.sessionmaker() as session:
            ctx = Ctx(session=session, settings=self.settings, storage=self.storage, verifier=self.verifier)
            async with session.begin():
                yield ctx
                if self.fanout is not None and ctx.channels:
                    await self.fanout.publish(session, ctx.channels)
        self.hub.notify(*ctx.channels)

    @asynccontextmanager
    async def read(self) -> AsyncIterator[AsyncSession]:
        async with self.sessionmaker() as session:
            yield session
