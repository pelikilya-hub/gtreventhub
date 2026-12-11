"""Надёжность: данные не теряются и не двоятся, терминал сам выходит из зависаний,
администратор может обслужить его удалённо.

Здесь проверяется то, что обычный осмотр не задевает: обрыв связи в момент отправки
результата, зависший прибор, зависший цикл программы, просьбы администратора терминалу,
сверка данных в базе и на диске.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import delete, select, update
from test_device_agent import Driver, Terminal, _value, device_config, staff_headers, until

from conftest import DEVICE_SERIAL
from helpers import NORMAL, DeviceClient, DriverClient, StaffClient, err, ok, run_exam
from medosmotr_device import maintenance, sdnotify
from medosmotr_device.hal import camera_ffmpeg
from medosmotr_device.maintenance import RestartRequested
from medosmotr_server import cli, integrity
from medosmotr_server.models import Exam, Measurement, Media

MAINT_SCRIPT = Path(__file__).resolve().parents[1] / "deploy" / "device" / "medosmotr-maint"


@pytest.fixture
async def ahttp(server):  # noqa: ANN001
    async with httpx.AsyncClient(base_url=server.url, timeout=30) as client:
        yield client


def admin_client(http: httpx.Client) -> StaffClient:
    return StaffClient(http, "admin", "admin12345")


def device_id(admin: StaffClient) -> int:
    return ok(admin.get("/api/admin/devices"))["items"][0]["id"]


# --------------------------------------------------------------------------
# Данные: результат записывается ровно один раз
# --------------------------------------------------------------------------


def start_exam(http: httpx.Client) -> tuple[DeviceClient, DriverClient, str]:
    device, driver = DeviceClient(http), DriverClient(http).login()
    exam_id = driver.create_exam(device.pairing_token())["id"]
    device.expect("start_exam")
    device.started(exam_id)
    ok(driver.post(f"/exams/{exam_id}/complaints", {"has_complaints": False}))
    return device, driver, exam_id


def test_result_sent_twice_is_stored_once(http):  # noqa: ANN001
    """Связь оборвалась после того, как сервер записал результат: терминал шлёт его снова — записи не двоятся."""
    device, driver, exam_id = start_exam(http)
    for kind in ("alcohol", "blood_pressure", "temperature"):
        ok(driver.post(f"/exams/{exam_id}/steps/{kind}/start"))
        attempt = device.expect("run_step")["payload"]["attempt"]
        assert attempt == 1
        body = {"data": NORMAL[kind], "attempt": attempt}
        ok(device.post(f"/exams/{exam_id}/steps/{kind}/measurement", body))
        # Тот же результат ещё дважды — в том числе когда осмотр уже ушёл дальше.
        ok(device.post(f"/exams/{exam_id}/steps/{kind}/measurement", body))
        ok(device.post(f"/exams/{exam_id}/steps/{kind}/measurement", body))
    assert device.expect("finish_exam")["exam_id"] == exam_id
    device.upload(exam_id, "video", "video/mp4", b"fake-mp4-bytes")

    card = StaffClient(http).claim()
    assert card["id"] == exam_id
    assert [(m["kind"], m["attempt"]) for m in card["measurements"]] == [
        ("alcohol", 1),
        ("blood_pressure", 1),
        ("temperature", 1),
    ]
    # Без номера попытки сервер повтор не узнаёт и отвечает, как раньше, отказом — но тоже ничего не пишет.
    err(device.measure(exam_id, "alcohol", NORMAL["alcohol"]), 409, "wrong_state")


def test_late_message_about_old_attempt_does_not_touch_the_new_one(http):  # noqa: ANN001
    """Сообщение «не получилось» о первой попытке догнало сервер, когда уже идёт вторая."""
    device, driver, exam_id = start_exam(http)
    ok(driver.post(f"/exams/{exam_id}/steps/alcohol/start"))
    assert device.expect("run_step")["payload"]["attempt"] == 1
    failed = {"code": "weak_blow", "message": "Слабый выдох", "attempt": 1}
    ok(device.post(f"/exams/{exam_id}/steps/alcohol/failed", failed))
    ok(device.post(f"/exams/{exam_id}/steps/alcohol/failed", failed))  # повтор — без последствий
    step = driver.exam(exam_id)["steps"][0]
    assert (step["status"], step["attempts"]) == ("failed", 1)

    ok(driver.post(f"/exams/{exam_id}/steps/alcohol/start"))
    assert device.expect("run_step")["payload"]["attempt"] == 2
    err(device.post(f"/exams/{exam_id}/steps/alcohol/failed", failed), 409, "stale_attempt")
    err(
        device.post(f"/exams/{exam_id}/steps/alcohol/measurement", {"data": NORMAL["alcohol"], "attempt": 1}),
        409,
        "stale_attempt",
    )
    assert driver.exam(exam_id)["steps"][0]["status"] == "running"
    ok(device.post(f"/exams/{exam_id}/steps/alcohol/measurement", {"data": NORMAL["alcohol"], "attempt": 2}))
    step = driver.exam(exam_id)["steps"][0]
    assert (step["status"], step["attempts"]) == ("done", 2)


def test_terminal_short_of_disk_space_takes_no_exams(http):  # noqa: ANN001
    """Места под видео не осталось — терминал честно не выдаёт QR, а администратор видит причину."""
    device, admin = DeviceClient(http), admin_client(http)
    reply = device.heartbeat(need_pairing=True, health={"disk_free_mb": 120, "spool_files": 14, "uptime_s": 60})
    assert reply["pairing"] is None and reply["blocked"]["code"] == "disk_full"
    row = ok(admin.get("/api/admin/devices"))["items"][0]
    assert row["blocked"]["code"] == "disk_full" and row["health"]["spool_files"] == 14
    reply = device.heartbeat(need_pairing=True, health={"disk_free_mb": 21_000, "spool_files": 0})
    assert reply["blocked"] is None and reply["pairing"]["token"]


# --------------------------------------------------------------------------
# Сверка данных
# --------------------------------------------------------------------------


def verify(server, deep: bool = True) -> integrity.Report:  # noqa: ANN001
    rt = cli._runtime(server.settings)

    async def run() -> integrity.Report:
        try:
            return await integrity.verify(rt, deep=deep)
        finally:
            await rt.engine.dispose()

    return asyncio.run(run())


def change(server, statement) -> None:  # noqa: ANN001
    """Испортить запись в обход программы — как это сделал бы сбой диска или чужая рука."""
    rt = cli._runtime(server.settings)

    async def run() -> None:
        try:
            async with rt.uow() as ctx:
                await ctx.session.execute(statement)
        finally:
            await rt.engine.dispose()

    asyncio.run(run())


def completed_exam(http: httpx.Client, device: DeviceClient | None = None) -> str:
    device, driver = device or DeviceClient(http), DriverClient(http).login()
    exam_id = run_exam(http, device, driver, video=b"video-bytes-" * 100)
    device.upload(exam_id, "photo", "image/jpeg", b"\xff\xd8\xff" + b"photo" * 50)
    medic = StaffClient(http)
    assert medic.claim()["id"] == exam_id
    medic.decide(exam_id, "admitted")
    return exam_id


def test_verify_passes_on_healthy_data_and_names_every_damage(server, http):  # noqa: ANN001
    device = DeviceClient(http)
    exam_id = completed_exam(http, device)
    device.expect("show_result")
    # Второй осмотр остаётся в очереди медработника: сверка проверяет и незавершённые.
    waiting = run_exam(http, device, DriverClient(http, "+79990000002").login())

    report = verify(server)
    assert report.ok, report.problems
    assert report.checked == {"exams": 2, "completed": 1, "measurements": 6, "files": 3, "files_hashed": 3}
    assert report.stray_files == []
    assert "Расхождений нет" in integrity.render(report)

    # 1. Файл видео пропал с диска.
    rt = cli._runtime(server.settings)
    video_key = None

    async def find_video() -> str:
        try:
            async with rt.read() as session:
                return await session.scalar(
                    select(Media.storage_key).where(Media.exam_id == exam_id, Media.kind == "video")
                )
        finally:
            await rt.engine.dispose()

    video_key = asyncio.run(find_video())
    video_path = Path(server.settings.media_dir) / video_key
    original = video_path.read_bytes()
    video_path.unlink()
    assert {p["code"] for p in verify(server).problems} == {"media_missing"}

    # 2. Файл на месте и того же размера, но содержимое другое — это ловит только глубокая сверка.
    video_path.write_bytes(original[:-1] + b"X")
    assert verify(server, deep=False).ok
    assert {p["code"] for p in verify(server).problems} == {"media_hash"}
    video_path.write_bytes(original)
    assert verify(server).ok

    # 3. Лишний файл в хранилище — не потеря данных, но в отчёте он виден.
    stray = video_path.with_name("обрывок.part")
    stray.write_bytes(b"x")
    report = verify(server)
    assert report.ok and len(report.stray_files) == 1
    stray.unlink()

    # 4. Результат измерения в завершённом осмотре изменён после подписи.
    change(
        server,
        update(Measurement)
        .where(Measurement.exam_id == exam_id, Measurement.kind == "alcohol")
        .values(data={"mg_per_l": 0.05}),
    )
    codes = {p["code"] for p in verify(server).problems}
    assert codes == {"result_mismatch", "measurements_changed"}
    change(
        server,
        update(Measurement)
        .where(Measurement.exam_id == exam_id, Measurement.kind == "alcohol")
        .values(data=NORMAL["alcohol"]),
    )
    assert verify(server).ok

    # 5. Изменён сам текст заключения.
    rt2 = cli._runtime(server.settings)

    async def payload() -> str:
        try:
            async with rt2.read() as session:
                return await session.scalar(select(Exam.signed_payload).where(Exam.id == exam_id))
        finally:
            await rt2.engine.dispose()

    text = asyncio.run(payload())
    change(server, update(Exam).where(Exam.id == exam_id).values(signed_payload=text.replace("admitted", "admittеd")))
    assert {p["code"] for p in verify(server).problems} == {"payload_hash"}
    change(server, update(Exam).where(Exam.id == exam_id).values(signed_payload=text))

    # 6. У осмотра, ждущего медработника, пропала запись измерения.
    change(server, delete(Measurement).where(Measurement.exam_id == waiting, Measurement.kind == "temperature"))
    report = verify(server)
    assert [(p["exam_id"], p["code"]) for p in report.problems] == [(waiting, "measurement_missing")]
    assert "РАСХОЖДЕНИЙ: 1" in integrity.render(report)


def test_verify_command_returns_nonzero_when_something_is_wrong(server, http, monkeypatch, capsys):  # noqa: ANN001
    """Команду ставят в расписание и на проверку резервной копии: по коду возврата видно, всё ли цело."""
    exam_id = completed_exam(http)
    monkeypatch.setenv("MEDOSMOTR_DATABASE_URL", server.settings.database_url)
    monkeypatch.setenv("MEDOSMOTR_MEDIA_DIR", str(server.settings.media_dir))
    monkeypatch.setenv("MEDOSMOTR_SECRET_KEY", server.settings.secret_key)
    assert cli.main(["verify", "--deep"]) == 0
    assert "Расхождений нет" in capsys.readouterr().out

    change(server, update(Exam).where(Exam.id == exam_id).values(results={"alcohol": {"mg_per_l": 0.3}}))
    assert cli.main(["verify", "--json"]) == 1
    found = json.loads(capsys.readouterr().out)
    assert found["ok"] is False and {p["code"] for p in found["problems"]} == {"result_mismatch"}


# --------------------------------------------------------------------------
# Удалённое обслуживание: правила на сервере
# --------------------------------------------------------------------------


def test_maintenance_request_reaches_terminal_and_result_is_kept(http):  # noqa: ANN001
    device, admin = DeviceClient(http), admin_client(http)
    dev = device_id(admin)
    listing = ok(admin.get(f"/api/admin/devices/{dev}/maintenance"))
    assert [a["code"] for a in listing["actions"]] == list(maintenance.ACTIONS) and listing["items"] == []

    task = ok(admin.post(f"/api/admin/devices/{dev}/maintenance", {"action": "diagnostics"}))
    assert task["state"] == "queued" and task["title"] == "Отчёт о состоянии"
    # Вторая такая же просьба, пока первая не выполнена, не нужна.
    err(admin.post(f"/api/admin/devices/{dev}/maintenance", {"action": "diagnostics"}), 409, "already_queued")

    command = device.expect("maintenance")
    assert command["payload"] == {"task_id": task["id"], "action": "diagnostics"}
    report = {"agent": {"version": "test"}, "log": ["строка журнала"]}
    result = {"ok": True, "detail": "", "report": report}
    ok(device.post(f"/maintenance/{task['id']}/result", result))
    ok(device.post(f"/maintenance/{task['id']}/result", {"ok": False, "detail": "повтор"}))  # ничего не меняет

    item = ok(admin.get(f"/api/admin/devices/{dev}/maintenance"))["items"][0]
    assert item["state"] == "done" and item["report"] == report
    assert item["requested_by"] == "Администратор" and item["finished_at"]
    # Отчёт снимает команду с очереди: терминал, начавший «с чистого листа», её больше не получит.
    assert DeviceClient(http).commands() == []


def test_maintenance_is_admin_only_and_limited_to_known_actions(http):  # noqa: ANN001
    admin = admin_client(http)
    dev = device_id(admin)
    err(admin.post(f"/api/admin/devices/{dev}/maintenance", {"action": "run_shell"}), 422, "bad_action")
    err(admin.post("/api/admin/devices/999999/maintenance", {"action": "diagnostics"}), 404, "not_found")
    medic = StaffClient(http)
    assert medic.post(f"/api/admin/devices/{dev}/maintenance", {"action": "reboot"}).status_code == 403
    # Чужой терминал не может отчитаться за задание.
    task = ok(admin.post(f"/api/admin/devices/{dev}/maintenance", {"action": "diagnostics"}))
    other = http.post(
        f"/api/device/maintenance/{task['id']}/result",
        json={"ok": True},
        headers={"Authorization": "Device T-OTHER:wrong"},
    )
    assert other.status_code == 401


def test_reboot_during_exam_needs_explicit_confirmation(http):  # noqa: ANN001
    device, _driver, _exam_id = start_exam(http)
    admin = admin_client(http)
    dev = device_id(admin)
    for action in ("reboot", "restart_agent"):
        err(admin.post(f"/api/admin/devices/{dev}/maintenance", {"action": action}), 409, "device_busy")
    # Отчёт о состоянии осмотру не мешает — его можно просить в любой момент.
    ok(admin.post(f"/api/admin/devices/{dev}/maintenance", {"action": "diagnostics"}))
    task = ok(admin.post(f"/api/admin/devices/{dev}/maintenance", {"action": "reboot", "force": True}))
    assert task["state"] == "queued"
    assert [c["type"] for c in device.commands(wait=2)] == ["maintenance", "maintenance"]


def test_maintenance_request_expires_if_terminal_never_comes(server_factory):  # noqa: ANN001
    """Перезагрузка, «догнавшая» терминал через сутки после просьбы, никому не нужна."""
    server = server_factory(maintenance_ttl_s=0)
    with httpx.Client(base_url=server.url, timeout=30) as http:
        admin = admin_client(http)
        dev = device_id(admin)
        task = ok(admin.post(f"/api/admin/devices/{dev}/maintenance", {"action": "reboot"}))

        def state() -> str:
            return ok(admin.get(f"/api/admin/devices/{dev}/maintenance"))["items"][0]["state"]

        until_at = time.monotonic() + 15
        while state() != "expired":
            assert time.monotonic() < until_at, "задание не снято"
            time.sleep(0.2)
        item = ok(admin.get(f"/api/admin/devices/{dev}/maintenance"))["items"][0]
        assert item["id"] == task["id"] and item["detail"] == "Терминал не вышел на связь"
        assert DeviceClient(http).commands() == [], "снятая команда терминалу не уходит"


# --------------------------------------------------------------------------
# Терминал: связь, зависания, самоперезапуск
# --------------------------------------------------------------------------


async def test_agent_resends_result_when_reply_was_lost(server, ahttp, tmp_path):  # noqa: ANN001
    """Сервер записал результат, но ответ до терминала не дошёл. Терминал повторяет — запись одна."""
    async with Terminal(device_config(server.url, tmp_path)) as terminal:
        real_post = terminal.api.exam_post
        lost: list[str] = []

        async def flaky(exam_id: str, suffix: str, body: dict[str, Any] | None = None) -> None:
            await real_post(exam_id, suffix, body)
            if suffix.endswith("/measurement") and suffix not in lost:
                lost.append(suffix)
                raise httpx.ReadError("ответ потерян")

        terminal.api.exam_post = flaky  # type: ignore[method-assign]
        driver = await Driver(ahttp).login()
        exam_id = await driver.pass_exam(terminal)
        view = await driver.wait_exam(exam_id, lambda v: v["state"] == "awaiting_medic", "осмотр в очереди медика")
        assert [s["status"] for s in view["steps"]] == ["done", "done", "done"]
        assert len(lost) == 3, "каждый из трёх ответов был «потерян» по разу"

        medic = await staff_headers(ahttp)
        card = (await ahttp.post("/api/medic/queue/claim", headers=medic)).json()["exam"]
        assert [(m["kind"], m["attempt"]) for m in card["measurements"]] == [
            ("alcohol", 1),
            ("blood_pressure", 1),
            ("temperature", 1),
        ]


async def test_agent_keeps_result_through_connection_loss(server, ahttp, tmp_path):  # noqa: ANN001
    """Связь пропала в момент отправки результата. Терминал не бросает его, а досылает, когда связь вернулась."""
    async with Terminal(device_config(server.url, tmp_path)) as terminal:
        real_post = terminal.api.exam_post
        down = asyncio.Event()
        down.set()
        refused = 0

        async def offline(exam_id: str, suffix: str, body: dict[str, Any] | None = None) -> None:
            nonlocal refused
            if down.is_set() and suffix.endswith("/measurement"):
                refused += 1
                raise httpx.ConnectError("нет связи")
            await real_post(exam_id, suffix, body)

        terminal.api.exam_post = offline  # type: ignore[method-assign]
        thermometer = terminal.agent.instruments["temperature"]
        real_measure = thermometer.measure
        measured: list[dict[str, Any]] = []

        async def measure(progress: Any) -> dict[str, Any]:
            measured.append(await real_measure(progress))
            return measured[-1]

        thermometer.measure = measure  # type: ignore[method-assign]
        driver = await Driver(ahttp).login()
        exam_id = (await driver.post("/exams", {"token": await terminal.pairing_token()}))["id"]
        await driver.wait_exam(exam_id, lambda v: v["device_ready"], "терминал начал осмотр")
        await driver.post(f"/exams/{exam_id}/steps/temperature/start")
        await until(lambda: _value(refused >= 2), "две неудачные попытки отправки", timeout=20)
        # Человек видит на экране терминала, что происходит, а сервер результата ещё не знает.
        assert "Нет связи" in terminal.screen.get("exam")["text"]
        assert (await driver.exam(exam_id))["steps"][2]["status"] == "running"

        down.clear()
        view = await driver.wait_exam(exam_id, lambda v: v["steps"][2]["status"] == "done", "результат дошёл")
        assert len(measured) == 1, "прибор измерял один раз — повторялась только отправка"
        assert view["steps"][2]["result"] == measured[0]
        await until(
            lambda: _value("Связь восстановлена" in (terminal.screen.get("exam") or {}).get("text", "")),
            "экран сообщил о восстановлении связи",
        )


async def test_hung_instrument_is_cut_off_and_can_be_retried(server, ahttp, tmp_path):  # noqa: ANN001
    """Прибор завис и не отвечает. Терминал не ждёт вечно: измерение считается неудачным, его можно повторить."""
    config = device_config(server.url, tmp_path)
    config.measure_timeout_s = 0.5
    async with Terminal(config) as terminal:
        thermometer = terminal.agent.instruments["temperature"]
        real_measure = thermometer.measure

        async def hang(progress: Any) -> dict[str, Any]:
            await asyncio.sleep(3600)
            return {}

        thermometer.measure = hang  # type: ignore[method-assign]
        driver = await Driver(ahttp).login()
        exam_id = (await driver.post("/exams", {"token": await terminal.pairing_token()}))["id"]
        await driver.wait_exam(exam_id, lambda v: v["device_ready"], "терминал начал осмотр")
        await driver.post(f"/exams/{exam_id}/steps/temperature/start")
        view = await driver.wait_exam(exam_id, lambda v: v["steps"][2]["status"] == "failed", "измерение прервано")
        assert view["steps"][2]["error"] == "Прибор не ответил вовремя. Повторите измерение"
        assert view["state"] == "in_progress"

        thermometer.measure = real_measure  # type: ignore[method-assign]
        await driver.post(f"/exams/{exam_id}/steps/temperature/start")
        view = await driver.wait_exam(exam_id, lambda v: v["steps"][2]["status"] == "done", "повторное измерение")
        assert view["steps"][2]["attempts"] == 2


class NotifySocket:
    """Сокет, в который программа пишет сообщения для systemd (как NOTIFY_SOCKET)."""

    def __init__(self, path: Path) -> None:
        # Путь сокета AF_UNIX ограничен примерно сотней байт, а временная папка теста бывает длиннее.
        self.folder = None if len(os.fsencode(path)) < 100 else tempfile.mkdtemp(prefix="mo-", dir="/tmp")  # noqa: S108
        self.path = str(path) if self.folder is None else str(Path(self.folder) / path.name)
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
        self.sock.bind(self.path)
        self.sock.setblocking(False)
        self.seen: list[str] = []
        self._reader = asyncio.create_task(self._read())

    async def _read(self) -> None:
        """Читать без остановки, как systemd: иначе очередь сокета заполнится за секунду."""
        while True:
            try:
                self.seen += self.sock.recv(4096).decode().split("\n")
            except BlockingIOError:
                await asyncio.sleep(0.02)

    async def close(self) -> None:
        self._reader.cancel()
        await asyncio.gather(self._reader, return_exceptions=True)
        self.sock.close()
        if self.folder is not None:
            shutil.rmtree(self.folder, ignore_errors=True)


async def test_stalled_loop_makes_agent_ask_for_restart(server, tmp_path, monkeypatch):  # noqa: ANN001
    """Цикл команд завис. Программа перестаёт сообщать systemd «я жива» и сама завершается, чтобы её запустили заново."""
    notify = NotifySocket(tmp_path / "notify.sock")
    monkeypatch.setenv("NOTIFY_SOCKET", notify.path)
    monkeypatch.setenv("WATCHDOG_USEC", "600000")
    assert sdnotify.watchdog_interval() == pytest.approx(0.2)
    config = device_config(server.url, tmp_path)
    config.stall_after_s = 1.5
    terminal = Terminal(config)
    real_commands = terminal.api.commands
    frozen = asyncio.Event()

    async def commands(after: int | None, wait: float) -> list[dict[str, Any]]:
        if frozen.is_set():
            await asyncio.sleep(3600)  # запрос «повис» и не возвращается
        return await real_commands(after, min(wait, 0.3))

    terminal.api.commands = commands  # type: ignore[method-assign]
    terminal.kiosk.start()
    try:
        task = asyncio.create_task(terminal.agent.run())
        await terminal.pairing_token()
        await asyncio.sleep(0.6)
        assert notify.seen[0] == "READY=1" and "WATCHDOG=1" in notify.seen
        assert "STATUS=QR на экране, ждёт человека" in notify.seen
        assert terminal.agent.stalled() is None

        frozen.set()
        with pytest.raises(RestartRequested, match="commands"):
            await asyncio.wait_for(task, timeout=20)
        await until(lambda: _value("STOPPING=1" in notify.seen), "программа сообщила об остановке", timeout=3)
    finally:
        terminal.kiosk.stop()
        await terminal.api.close()
        await notify.close()


async def test_frozen_instrument_check_does_not_stop_heartbeat(server, ahttp, tmp_path, monkeypatch):  # noqa: ANN001
    """Прибор не отвечает даже на проверку — терминал продолжает выходить на связь и сообщает о неисправности."""
    from medosmotr_device import agent as agent_module

    monkeypatch.setattr(agent_module, "DEVICE_CHECK_TIMEOUT_S", 0.3)
    terminal = Terminal(device_config(server.url, tmp_path))

    async def hang() -> tuple[bool, str]:
        await asyncio.sleep(3600)
        return True, ""

    terminal.agent.instruments["blood_pressure"].check = hang  # type: ignore[method-assign]
    async with terminal:
        await until(lambda: _value(terminal.screen.get("mode") == "blocked"), "терминал заблокирован")
        assert terminal.screen.get("message") == "Неисправность: тонометр"
        admin = await staff_headers(ahttp, "admin", "admin12345")
        row = (await ahttp.get("/api/admin/devices", headers=admin)).json()["items"][0]
        faulty = next(i for i in row["instruments"] if i["kind"] == "blood_pressure")
        assert faulty["ok"] is False and faulty["detail"] == "прибор не отвечает"
        assert row["online"] is True and row["health"]["uptime_s"] >= 0 and row["health"]["disk_free_mb"] > 0


# --------------------------------------------------------------------------
# Удалённое обслуживание: терминал выполняет просьбы
# --------------------------------------------------------------------------


async def ask(ahttp: httpx.AsyncClient, admin: dict[str, str], action: str, **extra: Any) -> dict[str, Any]:
    devices = (await ahttp.get("/api/admin/devices", headers=admin)).json()["items"]
    reply = await ahttp.post(
        f"/api/admin/devices/{devices[0]['id']}/maintenance", json={"action": action, **extra}, headers=admin
    )
    assert reply.status_code == 200, reply.text
    return {**reply.json(), "device_id": devices[0]["id"]}


async def task_done(ahttp: httpx.AsyncClient, admin: dict[str, str], task: dict[str, Any]) -> dict[str, Any]:
    async def probe() -> Any:
        items = (await ahttp.get(f"/api/admin/devices/{task['device_id']}/maintenance", headers=admin)).json()["items"]
        found = next(i for i in items if i["id"] == task["id"])
        return found if found["state"] != "queued" else None

    return await until(probe, f"терминал выполнил {task['action']}")


async def test_agent_sends_diagnostics_report_without_personal_data(server, ahttp, tmp_path, caplog):  # noqa: ANN001
    caplog.set_level(logging.INFO, logger="medosmotr")  # как на терминале: в журнал идут и обычные события
    async with Terminal(device_config(server.url, tmp_path)) as terminal:
        driver = await Driver(ahttp).login()
        exam_id = await driver.pass_exam(terminal)
        await driver.wait_exam(exam_id, lambda v: v["state"] == "awaiting_medic", "осмотр в очереди медика")

        admin = await staff_headers(ahttp, "admin", "admin12345")
        done = await task_done(ahttp, admin, await ask(ahttp, admin, "diagnostics"))
        assert done["state"] == "done"
        report = done["report"]
        assert report["agent"]["serial"] == DEVICE_SERIAL and report["agent"]["checksum"] == terminal.agent.sw_checksum
        assert report["agent"]["exam_in_progress"] is False and report["agent"]["screen"] == "idle"
        assert report["system"]["disk_free_mb"] > 0 and report["system"]["python"]
        assert report["network"]["server"] == server.url and report["network"]["heartbeat_failures"] == 0
        assert {i["kind"] for i in report["instruments"]} >= {"alcohol", "blood_pressure", "temperature", "camera"}
        assert any("команда start_exam" in line for line in report["log"])
        # В отчёте нет ни имени человека, ни результатов его измерений.
        text = json.dumps(report, ensure_ascii=False)
        assert "Иванов" not in text and "mg_per_l" not in text and "systolic" not in text


async def test_agent_restarts_on_request_and_does_not_loop(server, ahttp, tmp_path):  # noqa: ANN001
    """Администратор просит перезапустить программу. Она завершается, а запущенная заново не перезапускается снова."""
    config = device_config(server.url, tmp_path)
    admin = await staff_headers(ahttp, "admin", "admin12345")
    first = Terminal(config)
    first.kiosk.start()
    try:
        run = asyncio.create_task(first.agent.run())
        await first.pairing_token()
        task = await ask(ahttp, admin, "restart_agent")
        with pytest.raises(RestartRequested):
            await asyncio.wait_for(run, timeout=20)
        done = await task_done(ahttp, admin, task)
        assert (done["state"], done["detail"]) == ("done", "Программа перезапускается")
    finally:
        first.kiosk.stop()
        await first.api.close()

    # «systemd запустил программу заново»: та же папка на диске, новая программа.
    async with Terminal(config) as second:
        assert await second.pairing_token()
        await asyncio.sleep(1.0)
        assert second.agent.exam is None and second.screen.get("mode") == "idle"
        # Даже если бы команда пришла повторно (отчёт о ней не дошёл), второй раз она не выполняется.
        await second.agent._maintenance({"task_id": task["id"], "action": "restart_agent"})  # noqa: SLF001


async def test_restart_request_aborts_running_exam_only_when_forced(server, ahttp, tmp_path):  # noqa: ANN001
    config = device_config(server.url, tmp_path, speed=5.0)
    admin = await staff_headers(ahttp, "admin", "admin12345")
    terminal = Terminal(config)
    terminal.kiosk.start()
    try:
        run = asyncio.create_task(terminal.agent.run())
        driver = await Driver(ahttp).login()
        exam_id = (await driver.post("/exams", {"token": await terminal.pairing_token()}))["id"]
        await driver.wait_exam(exam_id, lambda v: v["device_ready"], "терминал начал осмотр")
        devices = (await ahttp.get("/api/admin/devices", headers=admin)).json()["items"]
        refused = await ahttp.post(
            f"/api/admin/devices/{devices[0]['id']}/maintenance", json={"action": "restart_agent"}, headers=admin
        )
        assert refused.status_code == 409 and refused.json()["error"]["code"] == "device_busy"

        await ask(ahttp, admin, "restart_agent", force=True)
        with pytest.raises(RestartRequested):
            await asyncio.wait_for(run, timeout=20)
        assert terminal.agent.exam is None
    finally:
        terminal.kiosk.stop()
        await terminal.api.close()

    # Программа запущена заново и об осмотре не знает — сервер закрывает его, человек начнёт сначала.
    async with Terminal(config) as again:
        view = await driver.wait_exam(exam_id, lambda v: v["state"] == "cancelled", "прерванный осмотр закрыт")
        assert view["cancel_reason"] == "device_restarted"
        assert await again.pairing_token()


RECORDER_SCRIPT = """
import asyncio, sys
from pathlib import Path
from medosmotr_device.hal.camera_ffmpeg import FfmpegCamera

async def main():
    camera = FfmpegCamera({"source": "test", "size": "320x240"})
    await camera.start(Path(sys.argv[1]))
    print(camera._proc.pid, flush=True)
    await asyncio.sleep(120)

asyncio.run(main())
"""


def process_alive(pid: int) -> bool:
    """Процесс существует и не «зомби» (зомби уже завершён, его просто ещё не убрали)."""
    try:
        stat = Path(f"/proc/{pid}/stat").read_text()
    except OSError:
        return False
    return stat[stat.rindex(")") + 2 :].split()[0] != "Z"


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="нужен ffmpeg")
@pytest.mark.skipif(not camera_ffmpeg.leash(), reason="нужен setpriv из util-linux")
def test_camera_recorder_dies_together_with_killed_program(tmp_path):  # noqa: ANN001
    """Программу терминала убили посреди записи. ffmpeg не остаётся работать сам по себе и не держит камеру."""
    program = subprocess.Popen(  # noqa: S603
        [sys.executable, "-c", RECORDER_SCRIPT, str(tmp_path / "work")], stdout=subprocess.PIPE, text=True
    )
    try:
        assert program.stdout is not None
        recorder = int(program.stdout.readline())
        assert process_alive(recorder)
        program.send_signal(signal.SIGKILL)
        program.wait(timeout=10)
        deadline = time.monotonic() + 10
        while process_alive(recorder) and time.monotonic() < deadline:
            time.sleep(0.05)
        assert not process_alive(recorder), "ffmpeg пережил программу терминала"
    finally:
        if program.poll() is None:
            program.kill()
            program.wait(timeout=10)


async def test_agent_start_removes_leftovers_of_interrupted_exam(server, tmp_path):  # noqa: ANN001
    """После сбоя посреди осмотра на диске остаётся недописанное видео. Новый запуск его убирает, очередь — нет."""
    config = device_config(server.url, tmp_path)
    stale = config.spool_dir / "work" / "interrupted-exam"
    stale.mkdir(parents=True)
    (stale / "record.frag.mp4").write_bytes(b"x" * 4096)
    terminal = Terminal(config)
    spool = terminal.agent.spool
    queued = tmp_path / "ready.mp4"
    queued.write_bytes(b"y" * 2048)
    spool.add("00000000-0000-0000-0000-000000000000", "video", "video/mp4", queued)

    async def keep() -> bool:
        """Не отправлять: осмотра с таким номером на сервере нет, он бы отказался от файла."""
        return True

    spool.flush = keep  # type: ignore[method-assign]
    async with terminal:
        assert await terminal.pairing_token()
        assert not (config.spool_dir / "work").exists()
    kept = [spool.files_dir / job["file"] for job in spool.pending()]
    assert [path.stat().st_size for path in kept] == [2048], "очередь отправки при запуске не трогается"


def make_maint_dir(root: Path) -> Path:
    for name in ("requests", "results"):
        (root / name).mkdir(parents=True)
    return root


def run_maint_script(maint_dir: Path, tmp_path: Path, remote_unit: bool = True) -> list[str]:
    """Запустить настоящий сценарий службы обслуживания с подставной командой systemctl.

    Возвращает, с какими аргументами сценарий вызывал systemctl."""
    stubs = tmp_path / "stubs"
    stubs.mkdir(exist_ok=True)
    calls = tmp_path / "systemctl.calls"
    state = tmp_path / "remote.active"
    stub = stubs / "systemctl"
    stub.write_text(
        "#!/bin/sh\n"
        f'echo "$*" >> "{calls}"\n'
        'case "$1" in\n'
        f"  cat) {'exit 0' if remote_unit else 'exit 1'} ;;\n"
        f'  start) touch "{state}" ;;\n'
        f'  stop) rm -f "{state}" ;;\n'
        f'  is-active) [ -e "{state}" ] ;;\n'
        "esac\n"
    )
    stub.chmod(0o755)
    env = {**os.environ, "PATH": f"{stubs}:{os.environ['PATH']}", "MEDOSMOTR_MAINT_DIR": str(maint_dir)}
    done = subprocess.run(["bash", str(MAINT_SCRIPT)], env=env, capture_output=True, text=True, check=False)
    assert done.returncode == 0, done.stderr
    lines = calls.read_text().splitlines() if calls.exists() else []
    calls.unlink(missing_ok=True)
    return lines


def test_maint_script_knows_four_actions_and_ignores_everything_else(tmp_path):  # noqa: ANN001
    maint = make_maint_dir(tmp_path / "maint")
    requests, results = maint / "requests", maint / "results"

    (requests / "restart-screen").touch()
    assert run_maint_script(maint, tmp_path)[0] == "restart medosmotr-kiosk.service"
    assert (results / "restart-screen").read_text().splitlines() == ["ok", "Экран перезапущен"]
    assert list(requests.iterdir()) == [] and (results / "remote-state").read_text().strip() == "off"

    (requests / "remote-on").touch()
    calls = run_maint_script(maint, tmp_path)
    assert "start medosmotr-remote.service" in calls
    assert (results / "remote-on").read_text().startswith("ok\n") and (results / "remote-state").read_text() == "on\n"
    (requests / "remote-off").touch()
    assert "stop medosmotr-remote.service" in run_maint_script(maint, tmp_path)
    assert (results / "remote-state").read_text() == "off\n"

    # Удалённый доступ не настроен — сценарий отвечает отказом и ничего не запускает.
    (requests / "remote-on").touch()
    calls = run_maint_script(maint, tmp_path, remote_unit=False)
    assert not any(call.startswith("start") for call in calls)
    assert (results / "remote-on").read_text().splitlines()[0] == "error"

    # Всё незнакомое — в том числе попытки подсунуть команду, ссылку или папку — просто удаляется.
    victim = tmp_path / "victim.txt"
    victim.write_text("цел")
    (requests / "rm -rf ..").write_text("reboot")
    (requests / ".hidden").write_text("x")
    (requests / "link").symlink_to(victim)
    (requests / "reboot.d").mkdir()
    os.symlink(victim, requests / "reboot")  # ссылка с именем настоящего действия — тоже не действие
    calls = run_maint_script(maint, tmp_path)
    assert calls == ["is-active --quiet medosmotr-remote.service"], calls
    assert list(requests.iterdir()) == [] and victim.read_text() == "цел"

    (requests / "reboot").touch()
    calls = run_maint_script(maint, tmp_path)
    assert calls[-1] == "reboot" and (results / "reboot").read_text().splitlines()[0] == "ok"


def test_maint_script_refuses_to_work_in_a_replaced_directory(tmp_path):  # noqa: ANN001
    """Если папку просьб подменили ссылкой на чужое место, сценарий в ней ничего не трогает."""
    maint = make_maint_dir(tmp_path / "maint")
    precious = tmp_path / "precious"
    precious.mkdir()
    (precious / "reboot").write_text("важный файл")
    (maint / "requests").rmdir()
    (maint / "requests").symlink_to(precious)
    env = {**os.environ, "MEDOSMOTR_MAINT_DIR": str(maint)}
    done = subprocess.run(["bash", str(MAINT_SCRIPT)], env=env, capture_output=True, text=True, check=False)
    assert done.returncode == 1 and "работать отказываюсь" in done.stderr
    assert (precious / "reboot").read_text() == "важный файл"


async def test_agent_asks_root_helper_for_privileged_actions(server, ahttp, tmp_path):  # noqa: ANN001
    """Перезапуск экрана и удалённый доступ: программа кладёт просьбу, сценарий с правами root её выполняет."""
    config = device_config(server.url, tmp_path)
    admin = await staff_headers(ahttp, "admin", "admin12345")

    # Служба обслуживания не установлена — терминал честно говорит об этом.
    config.maint_dir = tmp_path / "нет-такой-папки"
    async with Terminal(config):
        done = await task_done(ahttp, admin, await ask(ahttp, admin, "restart_screen"))
        assert done["state"] == "failed" and "не установлена служба обслуживания" in done["detail"]

    config.maint_dir = make_maint_dir(tmp_path / "maint")
    calls: list[str] = []

    async def path_unit() -> None:
        """То, что на терминале делает systemd: увидел файл в папке просьб — запустил сценарий."""
        while True:
            if any((config.maint_dir / "requests").iterdir()):
                calls.extend(await asyncio.to_thread(run_maint_script, config.maint_dir, tmp_path))
            await asyncio.sleep(0.1)

    watcher = asyncio.create_task(path_unit())
    try:
        async with Terminal(config) as terminal:
            await terminal.pairing_token()
            done = await task_done(ahttp, admin, await ask(ahttp, admin, "restart_screen"))
            assert (done["state"], done["detail"]) == ("done", "Экран перезапущен")
            assert "restart medosmotr-kiosk.service" in calls

            done = await task_done(ahttp, admin, await ask(ahttp, admin, "remote_on"))
            assert done["state"] == "done" and done["detail"].startswith("Удалённый доступ открыт")
            assert "start medosmotr-remote.service" in calls

            # Открытый удалённый доступ виден администратору в состоянии терминала.
            async def remote_shown() -> Any:
                row = (await ahttp.get("/api/admin/devices", headers=admin)).json()["items"][0]
                return row["health"].get("remote_access") is True

            terminal.agent._beat_now.set()  # noqa: SLF001
            await until(remote_shown, "признак удалённого доступа у администратора")

            done = await task_done(ahttp, admin, await ask(ahttp, admin, "remote_off"))
            assert (done["state"], done["detail"]) == ("done", "Удалённый доступ закрыт")

            done = await task_done(ahttp, admin, await ask(ahttp, admin, "reboot"))
            assert (done["state"], done["detail"]) == ("done", "Терминал перезагружается")
            await until(lambda: _value("reboot" in calls), "сценарий вызвал перезагрузку")
    finally:
        watcher.cancel()
        await asyncio.gather(watcher, return_exceptions=True)


# --------------------------------------------------------------------------
# Сервер: сторож, который перезапускает зависшее приложение
# --------------------------------------------------------------------------

HEALTHWATCH = Path(__file__).resolve().parents[1] / "deploy" / "server" / "healthwatch.sh"


def run_healthwatch(tmp_path: Path, healthy: bool) -> list[str]:
    """Запустить настоящий сценарий сторожа с подставной командой docker. Возвращает её вызовы."""
    stubs = tmp_path / "stubs"
    stubs.mkdir(exist_ok=True)
    calls = tmp_path / "docker.calls"
    calls.unlink(missing_ok=True)
    stub = stubs / "docker"
    stub.write_text(
        "#!/bin/sh\n"
        'case "$*" in\n'
        f'  *"exec -T app"*) echo "health" >> "{calls}"; exit {0 if healthy else 1} ;;\n'
        f'  *) echo "$*" >> "{calls}" ;;\n'
        "esac\n"
    )
    stub.chmod(0o755)
    env = {**os.environ, "PATH": f"{stubs}:{os.environ['PATH']}", "PAUSE": "0.1", "COMPOSE_DIR": "/srv/medosmotr"}
    done = subprocess.run(["bash", str(HEALTHWATCH)], env=env, capture_output=True, text=True, check=False)
    assert done.returncode == 0, done.stderr
    return calls.read_text().splitlines()


def test_server_watch_restarts_only_an_app_that_stopped_answering(tmp_path):  # noqa: ANN001
    assert run_healthwatch(tmp_path, healthy=True) == ["health"], "приложение отвечает — ничего не трогаем"
    calls = run_healthwatch(tmp_path, healthy=False)
    assert calls[:3] == ["health", "health", "health"], "одна неудача — ещё не повод: спрашиваем трижды"
    assert calls[3:] == ["compose --project-directory /srv/medosmotr restart --timeout 10 app"]
