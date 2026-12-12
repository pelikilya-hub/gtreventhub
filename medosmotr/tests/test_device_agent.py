"""Настоящий агент терминала (с эмуляторами приборов и тестовым видео) против настоящего сервера."""

from __future__ import annotations

import asyncio
import shutil
import socket
import struct
import time
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

import httpx
import pytest

from conftest import DEVICE_KEY, DEVICE_SERIAL, free_port
from medosmotr_device import __version__ as device_version
from medosmotr_device import hal
from medosmotr_device.agent import Agent
from medosmotr_device.api import ServerApi
from medosmotr_device.config import Config, from_dict
from medosmotr_device.kiosk import KioskServer, Screen
from medosmotr_device.spool import Spool

HAS_FFMPEG = shutil.which("ffmpeg") is not None


def device_config(server_url: str, tmp_path: Path, environment: dict[str, Any] | None = None, **sim: Any) -> Config:
    return from_dict(
        {
            "server": {"url": server_url, "serial": DEVICE_SERIAL, "key": DEVICE_KEY},
            "kiosk": {"listen": f"127.0.0.1:{free_port()}"},
            "agent": {"spool_dir": str(tmp_path / "spool"), "heartbeat_s": 1.0},
            "camera": {"driver": "ffmpeg" if HAS_FFMPEG else "none", "source": "test", "size": "320x240", "fps": 10},
            "environment": {"driver": "sim", **(environment or {})},
            "sim": {"scenario": "normal", "speed": 0.02, "seed": 7, **sim},
        }
    )


class Terminal:
    """Агент, запущенный в цикле событий теста."""

    def __init__(self, cfg: Config) -> None:
        self.cfg = cfg
        instruments, camera = hal.build(cfg)
        self.api = ServerApi(cfg.server_url, cfg.serial, cfg.key)
        self.screen = Screen(cfg.serial)
        self.kiosk = KioskServer(self.screen, cfg.kiosk_host, cfg.kiosk_port)
        self.agent = Agent(
            cfg,
            self.api,
            instruments,
            camera,
            self.screen,
            Spool(cfg.spool_dir, self.api),
            hal.build_environment(cfg),
        )
        self._task: asyncio.Task[None] | None = None

    async def __aenter__(self) -> Terminal:
        self.kiosk.start()
        self._task = asyncio.create_task(self.agent.run())
        return self

    async def __aexit__(self, *exc: object) -> None:
        assert self._task is not None
        self._task.cancel()
        await asyncio.gather(self._task, return_exceptions=True)
        self.kiosk.stop()
        await self.api.close()

    async def pairing_token(self) -> str:
        url = await until(lambda: _value(self.screen.get("pairing_url")), "QR на экране терминала")
        return url.split("t=")[1]


async def _value(value: Any) -> Any:
    return value


async def until(probe: Callable[[], Awaitable[Any]], what: str, timeout: float = 20.0) -> Any:
    deadline = time.monotonic() + timeout
    while True:
        value = await probe()
        if value:
            return value
        if time.monotonic() > deadline:
            raise AssertionError(f"не дождались: {what}")
        await asyncio.sleep(0.05)


class Driver:
    def __init__(self, http: httpx.AsyncClient, phone: str = "+79990000001") -> None:
        self.http = http
        self.phone = phone
        self.headers: dict[str, str] = {}

    async def login(self) -> Driver:
        code = (await self.http.post("/api/driver/auth/code", json={"phone": self.phone})).json()["dev_code"]
        reply = await self.http.post("/api/driver/auth/verify", json={"phone": self.phone, "code": code})
        self.headers = {"Authorization": f"Bearer {reply.json()['token']}"}
        await self.http.post("/api/driver/consent", headers=self.headers)
        return self

    async def post(self, path: str, body: dict[str, Any] | None = None) -> dict[str, Any]:
        reply = await self.http.post(f"/api/driver{path}", json=body or {}, headers=self.headers)
        assert reply.status_code < 300, reply.text
        return reply.json()

    async def exam(self, exam_id: str) -> dict[str, Any]:
        return (await self.http.get(f"/api/driver/exams/{exam_id}", headers=self.headers)).json()

    async def wait_exam(self, exam_id: str, done: Callable[[dict[str, Any]], bool], what: str) -> dict[str, Any]:
        async def probe() -> Any:
            view = await self.exam(exam_id)
            return view if done(view) else None

        return await until(probe, what)

    async def pass_exam(self, terminal: Terminal) -> str:
        """Пройти осмотр так, как это делает приложение на телефоне."""
        exam = await self.post("/exams", {"token": await terminal.pairing_token(), "kind": "pre_trip"})
        exam_id = exam["id"]
        await self.wait_exam(exam_id, lambda v: v["device_ready"], "терминал начал осмотр")
        await self.post(f"/exams/{exam_id}/complaints", {"has_complaints": False})
        for index, step in enumerate(exam["steps"]):
            await self.post(f"/exams/{exam_id}/steps/{step['kind']}/start")
            await self.wait_exam(
                exam_id, lambda v, i=index: v["steps"][i]["status"] in ("done", "failed"), f"измерение {step['kind']}"
            )
        return exam_id


async def staff_headers(http: httpx.AsyncClient, login: str = "medic", password: str = "medic12345") -> dict[str, str]:
    reply = await http.post("/api/staff/login", json={"login": login, "password": password})
    return {"Authorization": f"Bearer {reply.json()['token']}"}


@pytest.fixture
async def ahttp(server):  # noqa: ANN001
    async with httpx.AsyncClient(base_url=server.url, timeout=30) as client:
        yield client


@pytest.fixture
def release_server(server_factory):  # noqa: ANN001
    """Сервер с включённым освобождением терминала на время перерыва перед повтором давления."""
    return server_factory(release_terminal_for_bp_repeat=True, bp_repeat_min_s=2, bp_repeat_max_s=60)


async def test_agent_runs_a_whole_exam(server, ahttp, tmp_path):  # noqa: ANN001
    async with Terminal(device_config(server.url, tmp_path)) as terminal:
        driver = await Driver(ahttp).login()
        exam_id = await driver.pass_exam(terminal)

        view = await driver.wait_exam(exam_id, lambda v: v["state"] == "awaiting_medic", "осмотр в очереди медика")
        assert [s["status"] for s in view["steps"]] == ["done", "done", "done"]
        assert view["steps"][0]["result"] == {"mg_per_l": 0.0}

        medic = await staff_headers(ahttp)
        card = (await ahttp.post("/api/medic/queue/claim", headers=medic)).json()["exam"]
        assert card["id"] == exam_id and card["flags"] == []
        assert card["measurements"][0]["instrument"]["model"] == "Эмулятор"
        # Терминал сам сообщил, в каких условиях шёл осмотр, и чем он был в этот момент.
        assert card["device"]["conditions"]["lux"] == 420.0 and card["device"]["conditions"]["case_closed"] is True
        assert abs(card["device"]["conditions"]["clock_skew_s"]) < 5
        assert card["device"]["sw_version"] == device_version
        admin = await staff_headers(ahttp, "admin", "admin12345")
        row = (await ahttp.get("/api/admin/devices", headers=admin)).json()["items"][0]
        assert row["sw_checksum"] == terminal.agent.sw_checksum and len(row["sw_checksum"]) == 64
        assert [i["kind"] for i in row["instruments"]][-1] == "environment"
        if HAS_FFMPEG:
            kinds = [m["kind"] for m in card["media"]]
            assert kinds.count("video") == 1 and "photo" in kinds, kinds
            video = next(m for m in card["media"] if m["kind"] == "video")
            body = (await ahttp.get(video["url"])).content
            # Настоящий MP4: коробка ftyp в начале и индекс moov перед данными (перемотка в браузере).
            assert body[4:8] == b"ftyp" and body.index(b"moov") < body.index(b"mdat")
            photo = next(m for m in card["media"] if m["kind"] == "photo")
            assert (await ahttp.get(photo["url"])).content[:3] == b"\xff\xd8\xff"

        draft = (
            await ahttp.post(
                f"/api/medic/exams/{exam_id}/decision/prepare", json={"decision": "admitted"}, headers=medic
            )
        ).json()
        await ahttp.post(
            f"/api/medic/exams/{exam_id}/decision/commit", json={"payload_sha256": draft["sha256"]}, headers=medic
        )
        await until(lambda: _value((terminal.screen.get("toast") or {}).get("kind") == "ok"), "результат на экране")
        assert "допущен" in terminal.screen.get("toast")["text"]

        # Терминал освободился сразу после измерений и показывает новый QR для следующего человека.
        assert await terminal.pairing_token()
        # Рабочая папка осмотра убрана, очередь отправки пуста.
        assert not (terminal.cfg.spool_dir / "work" / exam_id).exists()
        assert terminal.agent.spool.pending() == []


async def test_agent_with_open_case_shows_no_qr(server, ahttp, tmp_path):  # noqa: ANN001
    """Корпус вскрыт — терминал сам сообщает об этом, и сервер не даёт ему код для QR."""
    config = device_config(server.url, tmp_path, environment={"case_closed": False})
    async with Terminal(config) as terminal:
        await until(lambda: _value(terminal.screen.get("mode") == "blocked"), "терминал заблокирован")
        assert terminal.screen.get("message") == "Вскрыт корпус терминала"
        assert terminal.screen.get("pairing_url") is None


async def test_agent_reports_failed_measurement_and_retries(server, ahttp, tmp_path):  # noqa: ANN001
    async with Terminal(device_config(server.url, tmp_path, scenario="fail_once")) as terminal:
        driver = await Driver(ahttp).login()
        exam = await driver.post("/exams", {"token": await terminal.pairing_token()})
        exam_id = exam["id"]
        await driver.wait_exam(exam_id, lambda v: v["device_ready"], "терминал начал осмотр")

        await driver.post(f"/exams/{exam_id}/steps/alcohol/start")
        view = await driver.wait_exam(exam_id, lambda v: v["steps"][0]["status"] == "failed", "отказ измерения")
        assert view["steps"][0]["error"] == "Измерение не удалось, попробуйте ещё раз"
        assert view["state"] == "in_progress"

        await driver.post(f"/exams/{exam_id}/steps/alcohol/start")
        view = await driver.wait_exam(exam_id, lambda v: v["steps"][0]["status"] == "done", "повторное измерение")
        assert view["steps"][0]["attempts"] == 2


def _step(view: dict[str, Any], kind: str) -> dict[str, Any]:
    return next(s for s in view["steps"] if s["kind"] == kind)


@pytest.mark.skipif(not HAS_FFMPEG, reason="нужен ffmpeg: проверяем два отрезка видео")
async def test_agent_pauses_for_bp_rest_and_resumes_as_one_video(release_server, tmp_path):  # noqa: ANN001
    """Сценарий after_rest: первое давление высокое → перерыв, терминал свободен; возврат по QR →
    второе давление в норме. Медработник получает два отрезка записи как видео одного осмотра."""
    server = release_server
    async with httpx.AsyncClient(base_url=server.url, timeout=30) as ahttp:
        async with Terminal(device_config(server.url, tmp_path, scenario="after_rest", speed=0.02)) as terminal:
            driver = await Driver(ahttp).login()
            exam_id = (await driver.post("/exams", {"token": await terminal.pairing_token()}))["id"]
            await driver.wait_exam(exam_id, lambda v: v["device_ready"], "терминал начал осмотр")
            await driver.post(f"/exams/{exam_id}/complaints", {"has_complaints": False})
            for kind in ("alcohol", "temperature"):
                await driver.post(f"/exams/{exam_id}/steps/{kind}/start")
                await driver.wait_exam(exam_id, lambda v, k=kind: _step(v, k)["status"] == "done", f"измерение {kind}")

            # Давление после «спешки» высокое — сервер назначает повтор и отпускает терминал.
            await driver.post(f"/exams/{exam_id}/steps/blood_pressure/start")
            await driver.wait_exam(
                exam_id, lambda v: _step(v, "blood_pressure")["status"] == "repeat", "назначен повтор"
            )
            paused = await driver.wait_exam(exam_id, lambda v: v["state"] == "paused", "осмотр на паузе")
            assert paused["device"]["serial"] == DEVICE_SERIAL
            await until(lambda: _value(terminal.agent.exam is None), "терминал освободился")
            await until(lambda: _value(terminal.agent.spool.pending() == []), "первый отрезок дослан")

            # Возврат по QR того же терминала, когда откроется окно повтора.
            await asyncio.sleep(2.1)
            resumed = await driver.post(f"/exams/{exam_id}/resume", {"token": await terminal.pairing_token()})
            assert resumed["state"] == "in_progress"
            await driver.wait_exam(exam_id, lambda v: v["device_ready"], "терминал снова начал осмотр")
            await driver.post(f"/exams/{exam_id}/steps/blood_pressure/start")
            await driver.wait_exam(exam_id, lambda v: _step(v, "blood_pressure")["status"] == "done", "повтор измерен")
            await driver.wait_exam(exam_id, lambda v: v["state"] == "awaiting_medic", "осмотр в очереди медика")
            await until(lambda: _value(terminal.agent.spool.pending() == []), "второй отрезок дослан")

            medic = await staff_headers(ahttp)
            card = (await ahttp.post("/api/medic/queue/claim", headers=medic)).json()["exam"]
            assert card["id"] == exam_id
            videos = [m for m in card["media"] if m["kind"] == "video"]
            assert len(videos) == 2, [m["kind"] for m in card["media"]]
            assert "video_missing" not in {f["code"] for f in card["flags"]}
            assert "bp_repeated" in {f["code"] for f in card["flags"]}


async def test_agent_cancels_exam_and_frees_terminal(server, ahttp, tmp_path):  # noqa: ANN001
    async with Terminal(device_config(server.url, tmp_path, speed=5.0)) as terminal:
        driver = await Driver(ahttp).login()
        exam_id = (await driver.post("/exams", {"token": await terminal.pairing_token()}))["id"]
        await driver.wait_exam(exam_id, lambda v: v["device_ready"], "терминал начал осмотр")
        await driver.post(f"/exams/{exam_id}/steps/blood_pressure/start")
        await until(
            lambda: _value((terminal.screen.get("exam") or {}).get("step") == "blood_pressure"), "шаг на экране"
        )

        # Отмена посреди измерения: агент обязан прервать его и освободиться.
        await driver.post(f"/exams/{exam_id}/cancel")
        await until(lambda: _value(terminal.agent.exam is None), "терминал освободился")
        assert await terminal.pairing_token()
        assert terminal.agent.spool.pending() == [], "видео отменённого осмотра не отправляется"


async def test_spool_resends_after_connection_loss(server, ahttp, tmp_path):  # noqa: ANN001
    """Файл, который не ушёл с первого раза, остаётся в очереди на диске и уходит позже."""
    async with Terminal(device_config(server.url, tmp_path)) as terminal:
        driver = await Driver(ahttp).login()
        exam_id = (await driver.post("/exams", {"token": await terminal.pairing_token()}))["id"]
        await driver.wait_exam(exam_id, lambda v: v["device_ready"], "терминал начал осмотр")

    # Терминал выключен. Кладём файл в очередь и пробуем отправить на несуществующий сервер.
    spool_dir = tmp_path / "spool2"
    dead = ServerApi("http://127.0.0.1:9", DEVICE_SERIAL, DEVICE_KEY)
    photo = tmp_path / "late.jpg"
    photo.write_bytes(b"\xff\xd8\xff" + b"0" * 2048)
    offline = Spool(spool_dir, dead)
    offline.add(exam_id, "photo", "image/jpeg", photo)
    assert await offline.flush() is False and len(offline.pending()) == 1
    await dead.close()

    # «Перезагрузка»: новая очередь на той же папке видит файл и отправляет его.
    alive = ServerApi(server.url, DEVICE_SERIAL, DEVICE_KEY)
    online = Spool(spool_dir, alive)
    assert len(online.pending()) == 1
    assert await online.flush() is True and online.pending() == []
    await alive.close()


def test_kiosk_page_survives_browser_closing_mid_request(capsys):  # noqa: ANN001
    """Браузер экрана перезапустили, пока он ждал ответа: в журнале нет страницы текста об ошибке."""
    screen = Screen("T-1")
    kiosk = KioskServer(screen, "127.0.0.1", 0)
    kiosk.start()
    try:
        version = screen.snapshot()["version"]
        with socket.create_connection(("127.0.0.1", kiosk.port)) as browser:
            browser.sendall(f"GET /state?v={version}&wait=0.5 HTTP/1.1\r\nHost: kiosk\r\n\r\n".encode())
            time.sleep(0.1)
            # Закрытие со сбросом: так выглядит для сервера убитый браузер.
            browser.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))
        time.sleep(1.0)  # ответ на прерванный запрос сервер пишет через полсекунды — уже в никуда
        answer = httpx.get(f"http://127.0.0.1:{kiosk.port}/state", timeout=5)
        assert answer.status_code == 200 and answer.json()["serial"] == "T-1"
    finally:
        kiosk.stop()
    assert "Traceback" not in capsys.readouterr().err


async def test_kiosk_page_serves_state(server, tmp_path):  # noqa: ANN001
    async with Terminal(device_config(server.url, tmp_path)) as terminal:
        await terminal.pairing_token()
        async with httpx.AsyncClient(base_url=f"http://127.0.0.1:{terminal.kiosk.port}") as kiosk:
            page = await kiosk.get("/")
            assert page.status_code == 200 and "Медицинский осмотр" in page.text
            state = (await kiosk.get("/state")).json()
            assert state["mode"] == "idle" and state["serial"] == DEVICE_SERIAL
            assert state["qr_svg"].startswith("<svg") and "/m/?t=" in state["pairing_url"]
            assert (await kiosk.get("/../agent.py")).status_code == 404
