"""Оповещения между процессами сервера (PostgreSQL LISTEN/NOTIFY).

Проверяется на двух серверах, работающих с одной базой: событие, записанное
через первый, должно сразу разбудить запрос, ожидающий на втором. Перепроверка
базы в этих тестах выставлена на 30 секунд — так что быстрый ответ возможен
только благодаря оповещению. На SQLite таких оповещений нет, тесты пропускаются.
"""

from __future__ import annotations

import asyncio
import os
import threading
import time

import asyncpg
import httpx
import pytest
from sqlalchemy.engine import make_url

from helpers import NORMAL, DeviceClient, DriverClient, StaffClient, ok

pytestmark = pytest.mark.skipif(
    not os.environ.get("MEDOSMOTR_TEST_DATABASE_URL", "").startswith("postgresql"),
    reason="нужен PostgreSQL: задайте MEDOSMOTR_TEST_DATABASE_URL",
)

SLOW = {"longpoll_db_recheck_s": 30.0, "longpoll_idle_recheck_s": 30.0}


def _wait_connected(server, timeout: float = 10.0) -> None:  # noqa: ANN001
    deadline = time.monotonic() + timeout
    while not server.app.state.rt.fanout.connected:
        assert time.monotonic() < deadline, "сервер не начал слушать оповещения PostgreSQL"
        time.sleep(0.05)


class _Waiter:
    """Долгий запрос в отдельном потоке: запоминает ответ и сколько его ждали."""

    def __init__(self, call) -> None:  # noqa: ANN001
        self.result = None
        self.seconds = 0.0
        self._call = call
        self._thread = threading.Thread(target=self._run, daemon=True)
        self._thread.start()

    def _run(self) -> None:
        began = time.monotonic()
        self.result = self._call()
        self.seconds = time.monotonic() - began

    def join(self) -> None:
        self._thread.join(timeout=40)
        assert not self._thread.is_alive(), "долгий запрос не вернулся"


def test_events_cross_server_processes(server_factory):  # noqa: ANN001
    first = server_factory(**SLOW)
    second = server_factory(fresh=False, **SLOW)
    _wait_connected(first)
    _wait_connected(second)

    with httpx.Client(base_url=first.url, timeout=40) as a, httpx.Client(base_url=second.url, timeout=40) as b:
        # Водитель и медработник ходят на первый сервер, терминал — на второй.
        device = DeviceClient(b)
        driver = DriverClient(a).login()
        token = device.pairing_token()
        assert device.commands() == []

        waiting = _Waiter(lambda: device.commands(wait=20))
        time.sleep(0.5)  # запрос терминала уже висит на втором сервере
        asked = time.monotonic()
        exam = driver.create_exam(token)
        waiting.join()
        assert [c["type"] for c in waiting.result] == ["start_exam"]
        assert time.monotonic() - asked < 3, f"команда шла {time.monotonic() - asked:.1f} с — оповещение не сработало"

        # Обратное направление: терминал пишет через второй сервер, телефон ждёт на первом.
        device.started(exam["id"])
        version = driver.exam(exam["id"])["version"]
        waiting = _Waiter(lambda: driver.exam(exam["id"], v=version, wait=20))
        time.sleep(0.5)
        ok(driver.post(f"/exams/{exam['id']}/complaints", {"has_complaints": False}))
        waiting.join()
        version = waiting.result["version"]

        ok(driver.post(f"/exams/{exam['id']}/steps/alcohol/start"))
        device.expect("run_step")
        version = driver.exam(exam["id"])["version"]
        waiting = _Waiter(lambda: driver.exam(exam["id"], v=version, wait=20))
        time.sleep(0.5)
        asked = time.monotonic()
        ok(device.measure(exam["id"], "alcohol", NORMAL["alcohol"]))
        waiting.join()
        assert time.monotonic() - asked < 3, "результат измерения не дошёл до телефона вовремя"
        assert waiting.result["version"] > version

        # Очередь медработника на втором сервере просыпается от события на первом.
        for kind in ("blood_pressure", "temperature"):
            ok(driver.post(f"/exams/{exam['id']}/steps/{kind}/start"))
            device.expect("run_step")
            ok(device.measure(exam["id"], kind, NORMAL[kind]))
        device.expect("finish_exam")
        medic = StaffClient(b)
        sig = ok(medic.get("/api/medic/queue"))["sig"]
        waiting = _Waiter(lambda: ok(medic.get("/api/medic/queue", sig=sig, wait=20)))
        time.sleep(0.5)
        asked = time.monotonic()
        device.upload(exam["id"], "video", "video/mp4", b"fake-mp4-bytes")
        ok(a.post(f"/api/device/exams/{exam['id']}/finished", json={"video_ok": True}, headers=device.headers))
        waiting.join()
        assert time.monotonic() - asked < 3, "очередь медработника не узнала о новом осмотре вовремя"
        assert waiting.result["waiting"] == 1


async def _kill_listener(origin: str) -> int:
    """Оборвать соединение слушателя со стороны PostgreSQL — как при сбое сети или перезапуске базы."""
    url = make_url(os.environ["MEDOSMOTR_TEST_DATABASE_URL"])
    conn = await asyncpg.connect(
        host=url.host, port=url.port, user=url.username, password=url.password, database=url.database
    )
    try:
        rows = await conn.fetch(
            "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = $1",
            f"medosmotr-fanout-{origin}",
        )
        return len(rows)
    finally:
        await conn.close()


def _wait_for(condition, timeout: float, message: str) -> None:  # noqa: ANN001
    deadline = time.monotonic() + timeout
    while not condition():
        assert time.monotonic() < deadline, message
        time.sleep(0.05)


def test_lost_listener_falls_back_to_db_recheck_then_reconnects(server_factory):  # noqa: ANN001
    settings = {"longpoll_db_recheck_s": 0.5, "longpoll_idle_recheck_s": 30.0}
    first = server_factory(**settings)
    second = server_factory(fresh=False, **settings)
    _wait_connected(first)
    _wait_connected(second)
    fanout = second.app.state.rt.fanout

    with httpx.Client(base_url=first.url, timeout=40) as a, httpx.Client(base_url=second.url, timeout=40) as b:
        device = DeviceClient(b)
        driver = DriverClient(a).login()
        token = device.pairing_token()
        assert device.commands() == []

        # Терминал ждёт на втором сервере, рассчитывая на оповещение (перепроверка — раз в 30 с)...
        waiting = _Waiter(lambda: device.commands(wait=20))
        time.sleep(0.5)
        # ...и тут связь второго сервера с PostgreSQL рвётся, а переподключиться ему не дают.
        fanout.retry_s = 3600
        assert asyncio.run(_kill_listener(fanout.origin)) == 1
        _wait_for(lambda: not fanout.connected, 3, "сервер не заметил обрыва связи")

        asked = time.monotonic()
        exam = driver.create_exam(token)
        waiting.join()
        assert [c["type"] for c in waiting.result] == ["start_exam"]
        assert time.monotonic() - asked < 3, "без оповещений событие должно дойти перепроверкой базы"
        device.started(exam["id"])


def test_listener_reconnects(server_factory):  # noqa: ANN001
    first = server_factory(**SLOW)
    second = server_factory(fresh=False, **SLOW)
    _wait_connected(first)
    _wait_connected(second)
    fanout = second.app.state.rt.fanout
    fanout.retry_s = 0.2

    assert asyncio.run(_kill_listener(fanout.origin)) == 1
    _wait_for(lambda: not fanout.connected, 3, "сервер не заметил обрыва связи")
    _wait_connected(second)

    with httpx.Client(base_url=first.url, timeout=40) as a, httpx.Client(base_url=second.url, timeout=40) as b:
        device = DeviceClient(b)
        driver = DriverClient(a).login()
        token = device.pairing_token()
        assert device.commands() == []
        waiting = _Waiter(lambda: device.commands(wait=20))
        time.sleep(0.5)
        asked = time.monotonic()
        driver.create_exam(token)
        waiting.join()
        assert [c["type"] for c in waiting.result] == ["start_exam"]
        assert time.monotonic() - asked < 3, "после переподключения оповещения должны работать снова"
