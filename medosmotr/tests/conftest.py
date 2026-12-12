"""Тесты гоняют настоящий сервер на свободном порту — так проверяются и долгие
запросы, и загрузка файлов, и статика, а не только функции.

По умолчанию база — временный файл SQLite. Чтобы прогнать то же самое на
PostgreSQL (как в проде), задайте MEDOSMOTR_TEST_DATABASE_URL.
"""

from __future__ import annotations

import asyncio
import os
import socket
import threading
import time
from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest
import uvicorn
from sqlalchemy.ext.asyncio import create_async_engine

from medosmotr_server import cli
from medosmotr_server.config import Settings
from medosmotr_server.main import create_app
from medosmotr_server.models import Base

DEVICE_SERIAL = "T-TEST"
DEVICE_KEY = "test-device-key"


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


async def _reset_database(url: str) -> None:
    engine = create_async_engine(url)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    await engine.dispose()


class LiveServer:
    def __init__(self, settings: Settings, port: int) -> None:
        self.settings = settings
        self.url = f"http://127.0.0.1:{port}"
        self.app = create_app(settings)
        config = uvicorn.Config(self.app, host="127.0.0.1", port=port, log_level="warning", timeout_graceful_shutdown=1)
        self._server = uvicorn.Server(config)
        self._thread = threading.Thread(target=self._server.run, daemon=True)

    def start(self) -> None:
        self._thread.start()
        deadline = time.monotonic() + 15
        while not self._server.started:
            if time.monotonic() > deadline or not self._thread.is_alive():
                raise RuntimeError("сервер не запустился")
            time.sleep(0.02)

    def stop(self) -> None:
        self._server.should_exit = True
        self._thread.join(timeout=15)


def make_settings(tmp_path: Path, port: int, **overrides: object) -> Settings:
    database_url = os.environ.get("MEDOSMOTR_TEST_DATABASE_URL") or f"sqlite+aiosqlite:///{tmp_path / 'test.db'}"
    values: dict[str, object] = {
        "database_url": database_url,
        "media_dir": tmp_path / "media",
        "public_base_url": f"http://127.0.0.1:{port}",
        "dev_mode": True,
        "secret_key": "test-secret",
        "otp_resend_after_s": 0,
        "longpoll_db_recheck_s": 0.5,
    }
    values.update(overrides)
    return Settings(**values)  # type: ignore[arg-type]


@pytest.fixture
def server_factory(tmp_path: Path) -> Iterator[object]:
    """Поднять сервер с нужными настройками: server_factory(require_video=False).

    fresh=False — ещё один процесс сервера на той же базе, без её пересоздания.
    """
    started: list[LiveServer] = []

    def factory(fresh: bool = True, **overrides: object) -> LiveServer:
        port = free_port()
        settings = make_settings(tmp_path, port, **overrides)
        if fresh:
            asyncio.run(_reset_database(settings.database_url))
            rt = cli._runtime(settings)

            async def seed() -> None:
                try:
                    await cli.seed_demo(rt, DEVICE_SERIAL, DEVICE_KEY)
                finally:
                    await rt.engine.dispose()

            asyncio.run(seed())
        live = LiveServer(settings, port)
        live.start()
        started.append(live)
        return live

    yield factory
    for live in started:
        live.stop()


@pytest.fixture
def server(server_factory) -> LiveServer:  # noqa: ANN001
    return server_factory()


@pytest.fixture
def http(server: LiveServer) -> Iterator[httpx.Client]:
    with httpx.Client(base_url=server.url, timeout=30) as client:
        yield client
