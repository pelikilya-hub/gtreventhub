"""Повторные измерения давления и пульса.

Пункт 12 Порядка (приказ Минздрава России от 30.05.2023 № 266н): «В случае
регистрации у осматриваемого отклонения величины артериального давления или
частоты пульса от нормативных значений проводится не более двух повторных
исследований с интервалом не менее 5 минут и не более 10 минут. В случае неявки
осматриваемого на повторное исследование учитываются первично полученные
результаты».
"""

from __future__ import annotations

import asyncio
import time

import httpx
from sqlalchemy import select

from helpers import NORMAL, DeviceClient, DriverClient, StaffClient, err, ok
from medosmotr_server import cli, exams
from medosmotr_server.models import Device

HIGH = {"systolic": 164, "diastolic": 101, "pulse": 72}
STILL_HIGH = {"systolic": 152, "diastolic": 96, "pulse": 70}
FAST_PULSE = {"systolic": 124, "diastolic": 80, "pulse": 118}
FINE = {"systolic": 128, "diastolic": 82, "pulse": 70}


class Visit:
    """Осмотр, доведённый до измерения давления."""

    def __init__(self, http: httpx.Client) -> None:
        self.device = DeviceClient(http)
        self.driver = DriverClient(http).login()
        self.id = self.driver.create_exam(self.device.pairing_token())["id"]
        self.device.expect("start_exam")
        self.device.started(self.id)
        ok(self.driver.post(f"/exams/{self.id}/complaints", {"has_complaints": False}))
        self.measure("alcohol", NORMAL["alcohol"])

    def start(self, kind: str) -> httpx.Response:
        return self.driver.post(f"/exams/{self.id}/steps/{kind}/start")

    def measure(self, kind: str, data: dict) -> dict:
        ok(self.start(kind))
        self.device.expect("run_step")
        ok(self.device.measure(self.id, kind, data))
        return self.step(kind)

    def step(self, kind: str) -> dict:
        return next(s for s in self.driver.exam(self.id)["steps"] if s["kind"] == kind)

    def to_medic(self, http: httpx.Client) -> dict:
        self.device.expect("finish_exam")
        self.device.upload(self.id, "video", "video/mp4", b"fake-mp4-bytes")
        ok(self.device.post(f"/exams/{self.id}/finished", {"video_ok": True}))
        card = StaffClient(http).claim()
        assert card["id"] == self.id
        return card


def _tick(server) -> dict:  # noqa: ANN001
    """Один проход фонового надзора — тот же, что сервер делает сам каждые несколько секунд."""
    rt = cli._runtime(server.settings)

    async def run() -> dict:
        try:
            async with rt.uow() as ctx:
                return await exams.watchdog_tick(ctx)
        finally:
            await rt.engine.dispose()

    return asyncio.run(run())


def _add_terminal(server, serial: str) -> str:  # noqa: ANN001
    """Завести второй терминал в той же организации; вернуть его ключ."""
    rt = cli._runtime(server.settings)

    async def run() -> str:
        try:
            async with rt.uow() as ctx:
                org_id = await ctx.session.scalar(select(Device.org_id).limit(1))
            return await cli._create_device(rt, serial, org_id, "КПП, пост № 2")
        finally:
            await rt.engine.dispose()

    return asyncio.run(run())


def test_deviating_pressure_is_remeasured_after_a_pause(server_factory):  # noqa: ANN001
    server = server_factory(bp_repeat_min_s=1, bp_repeat_max_s=30)
    with httpx.Client(base_url=server.url, timeout=30) as http:
        visit = Visit(http)
        step = visit.measure("blood_pressure", HIGH)
        # Отклонение не уходит сразу к медработнику: назначено повторное измерение.
        assert step["status"] == "repeat" and step["result"] == HIGH
        assert step["repeat_in_s"] == 1 and 25 <= step["repeat_left_s"] <= 30
        err(visit.start("blood_pressure"), 409, "repeat_too_early")

        # Пока идёт перерыв, можно измерить температуру — но осмотр на этом не заканчивается.
        assert visit.measure("temperature", NORMAL["temperature"])["status"] == "done"
        assert visit.driver.exam(visit.id)["state"] == "in_progress"
        assert visit.device.commands() == []

        time.sleep(1.1)
        ok(visit.start("blood_pressure"))
        assert visit.device.expect("run_step")["payload"] == {"kind": "blood_pressure", "attempt": 2}
        ok(visit.device.measure(visit.id, "blood_pressure", FINE))
        assert visit.step("blood_pressure")["status"] == "done"

        card = visit.to_medic(http)
        assert card["results"]["blood_pressure"] == FINE
        codes = {flag["code"] for flag in card["flags"]}
        assert "bp_repeated" in codes and "bp_high" not in codes
        repeated = next(flag for flag in card["flags"] if flag["code"] == "bp_repeated")
        assert repeated["message"] == "Давление измерялось повторно: 164/101, пульс 72 → 128/82, пульс 70"
        assert [m["data"] for m in card["measurements"] if m["kind"] == "blood_pressure"] == [HIGH, FINE]


def test_no_more_than_two_repeats(server_factory):  # noqa: ANN001
    server = server_factory(bp_repeat_min_s=0)
    with httpx.Client(base_url=server.url, timeout=30) as http:
        visit = Visit(http)
        assert visit.measure("blood_pressure", HIGH)["status"] == "repeat"
        second = visit.measure("blood_pressure", STILL_HIGH)
        assert second["status"] == "repeat" and second["repeats"] == 1
        # Третье измерение — второе повторное и последнее: что бы оно ни показало, шаг закрыт.
        third = visit.measure("blood_pressure", STILL_HIGH)
        assert third["status"] == "done" and third["repeats"] == 2
        err(visit.start("blood_pressure"), 409, "step_done")

        visit.measure("temperature", NORMAL["temperature"])
        card = visit.to_medic(http)
        codes = {flag["code"] for flag in card["flags"]}
        assert {"bp_high", "bp_repeated"} <= codes and "bp_repeat_missed" not in codes
        assert card["results"]["blood_pressure"] == STILL_HIGH


def test_pulse_alone_also_calls_for_a_repeat(server_factory):  # noqa: ANN001
    server = server_factory(bp_repeat_min_s=0)
    with httpx.Client(base_url=server.url, timeout=30) as http:
        visit = Visit(http)
        assert visit.measure("blood_pressure", FAST_PULSE)["status"] == "repeat"
        assert visit.measure("blood_pressure", FINE)["status"] == "done"


def test_declined_repeat_counts_the_first_result(server_factory):  # noqa: ANN001
    server = server_factory(bp_repeat_min_s=0)
    with httpx.Client(base_url=server.url, timeout=30) as http:
        visit = Visit(http)
        visit.measure("temperature", NORMAL["temperature"])
        assert visit.measure("blood_pressure", HIGH)["status"] == "repeat"
        assert visit.measure("blood_pressure", STILL_HIGH)["status"] == "repeat"
        # На второе повторное человек не остался. По Порядку учитывается ПЕРВИЧНЫЙ результат.
        view = ok(visit.driver.post(f"/exams/{visit.id}/steps/blood_pressure/skip-repeat"))
        assert view["state"] == "finishing"
        err(visit.driver.post(f"/exams/{visit.id}/steps/blood_pressure/skip-repeat"), 409, "wrong_state")

        card = visit.to_medic(http)
        assert card["results"]["blood_pressure"] == HIGH
        codes = {flag["code"] for flag in card["flags"]}
        assert {"bp_high", "bp_repeated", "bp_repeat_missed"} <= codes


def test_missed_repeat_window_closes_by_itself(server_factory):  # noqa: ANN001
    # Осмотр без движения считается брошенным уже через секунду — но не тот, что ждёт повторного измерения.
    server = server_factory(bp_repeat_min_s=0, bp_repeat_max_s=2, exam_idle_timeout_s=1)
    with httpx.Client(base_url=server.url, timeout=30) as http:
        visit = Visit(http)
        visit.measure("temperature", NORMAL["temperature"])
        assert visit.measure("blood_pressure", HIGH)["status"] == "repeat"

        time.sleep(1.2)
        _tick(server)
        assert visit.driver.exam(visit.id)["state"] == "in_progress"

        time.sleep(1.0)
        err(visit.start("blood_pressure"), 409, "repeat_expired")
        _tick(server)
        view = visit.driver.exam(visit.id)
        assert view["state"] == "finishing"
        assert visit.step("blood_pressure")["repeat_missed"] is True

        card = visit.to_medic(http)
        assert card["results"]["blood_pressure"] == HIGH
        assert {"bp_high", "bp_repeat_missed"} <= {flag["code"] for flag in card["flags"]}


def test_release_frees_terminal_and_resumes_by_qr(server_factory):  # noqa: ANN001
    """Настройка release_terminal_for_bp_repeat: на время перерыва терминал свободен, а вернуться к
    повтору можно, снова отсканировав QR того же терминала. Видео при этом состоит из двух отрезков."""
    server = server_factory(release_terminal_for_bp_repeat=True, bp_repeat_min_s=1, bp_repeat_max_s=30)
    with httpx.Client(base_url=server.url, timeout=30) as http:
        visit = Visit(http)
        visit.measure("temperature", NORMAL["temperature"])
        step = visit.measure("blood_pressure", HIGH)
        # Отклонение + всё остальное сделано + окно повтора ещё не открылось → терминал отпущен.
        assert step["status"] == "repeat"
        view = visit.driver.exam(visit.id)
        assert view["state"] == "paused"
        assert visit.step("blood_pressure")["repeat_in_s"] == 1
        assert visit.device.expect("pause_exam")["exam_id"] == visit.id
        # Первый отрезок записи терминал дослал и освободился — на нём сейчас нет идущего осмотра.
        visit.device.upload(visit.id, "video", "video/mp4", b"segment-one")
        visit.device.exam_id = None

        # Раньше времени вернуться нельзя.
        err(visit.driver.post(f"/exams/{visit.id}/resume", {"token": visit.device.pairing_token()}), 409,
            "repeat_too_early")  # fmt: skip

        time.sleep(1.1)
        resumed = ok(visit.driver.post(f"/exams/{visit.id}/resume", {"token": visit.device.pairing_token()}))
        assert resumed["state"] == "in_progress"
        assert visit.device.expect("start_exam")["exam_id"] == visit.id
        visit.device.started(visit.id)

        ok(visit.start("blood_pressure"))
        assert visit.device.expect("run_step")["payload"] == {"kind": "blood_pressure", "attempt": 2}
        ok(visit.device.measure(visit.id, "blood_pressure", FINE))
        assert visit.step("blood_pressure")["status"] == "done"

        card = visit.to_medic(http)  # терминал дошлёт второй отрезок записи
        assert card["results"]["blood_pressure"] == FINE
        assert [m["data"] for m in card["measurements"] if m["kind"] == "blood_pressure"] == [HIGH, FINE]
        assert len([m for m in card["media"] if m["kind"] == "video"]) == 2
        codes = {flag["code"] for flag in card["flags"]}
        assert "bp_repeated" in codes and "bp_high" not in codes and "video_missing" not in codes


def test_release_resume_only_on_the_same_terminal(server_factory):  # noqa: ANN001
    """Вернуться к повтору можно лишь на тот терминал, с которого начали: чужой QR отклоняется."""
    server = server_factory(release_terminal_for_bp_repeat=True, bp_repeat_min_s=1, bp_repeat_max_s=30)
    with httpx.Client(base_url=server.url, timeout=30) as http:
        visit = Visit(http)
        visit.measure("temperature", NORMAL["temperature"])
        assert visit.measure("blood_pressure", HIGH)["status"] == "repeat"
        assert visit.driver.exam(visit.id)["state"] == "paused"
        visit.device.expect("pause_exam")
        visit.device.exam_id = None

        time.sleep(1.1)
        other = DeviceClient(http, serial="MED-2", key=_add_terminal(server, "MED-2"))
        err(visit.driver.post(f"/exams/{visit.id}/resume", {"token": other.pairing_token()}), 409, "wrong_terminal")
        # А на свой — можно.
        ok(visit.driver.post(f"/exams/{visit.id}/resume", {"token": visit.device.pairing_token()}))
        assert visit.device.expect("start_exam")["exam_id"] == visit.id


def test_release_skip_from_pause_goes_straight_to_medic(server_factory):  # noqa: ANN001
    """С экрана паузы можно отказаться от повтора: осмотр уходит медработнику с первым результатом,
    не занимая терминал заново."""
    server = server_factory(release_terminal_for_bp_repeat=True, bp_repeat_min_s=1, bp_repeat_max_s=30)
    with httpx.Client(base_url=server.url, timeout=30) as http:
        visit = Visit(http)
        visit.measure("temperature", NORMAL["temperature"])
        assert visit.measure("blood_pressure", HIGH)["status"] == "repeat"
        assert visit.driver.exam(visit.id)["state"] == "paused"
        visit.device.expect("pause_exam")
        visit.device.upload(visit.id, "video", "video/mp4", b"segment-one")
        visit.device.exam_id = None

        view = ok(visit.driver.post(f"/exams/{visit.id}/steps/blood_pressure/skip-repeat"))
        assert view["state"] == "awaiting_medic"  # сразу к медику, без возврата на терминал
        assert visit.device.commands() == []  # терминалу ничего не ушло — он остался свободен

        card = StaffClient(http).claim()
        assert card["id"] == visit.id
        assert card["results"]["blood_pressure"] == HIGH
        codes = {flag["code"] for flag in card["flags"]}
        assert {"bp_high", "bp_repeat_missed"} <= codes and "video_missing" not in codes


def test_release_pause_survives_idle_but_closes_when_window_passes(server_factory):  # noqa: ANN001
    """Осмотр на паузе не считается брошенным (его срок — окно повтора). Когда окно закрывается,
    фоновый надзор сам доводит осмотр до медработника с первичным результатом."""
    server = server_factory(
        release_terminal_for_bp_repeat=True, bp_repeat_min_s=1, bp_repeat_max_s=2, exam_idle_timeout_s=1
    )
    with httpx.Client(base_url=server.url, timeout=30) as http:
        visit = Visit(http)
        visit.measure("temperature", NORMAL["temperature"])
        assert visit.measure("blood_pressure", HIGH)["status"] == "repeat"
        assert visit.driver.exam(visit.id)["state"] == "paused"
        visit.device.expect("pause_exam")
        visit.device.upload(visit.id, "video", "video/mp4", b"segment-one")
        visit.device.exam_id = None

        # Прошёл idle-таймаут, но осмотр на паузе не закрывается как брошенный.
        time.sleep(1.2)
        _tick(server)
        assert visit.driver.exam(visit.id)["state"] == "paused"

        # Окно повтора закрылось — надзор доводит осмотр до очереди с первым результатом.
        time.sleep(1.0)
        _tick(server)
        view = visit.driver.exam(visit.id)
        assert view["state"] == "awaiting_medic"
        assert visit.step("blood_pressure")["repeat_missed"] is True
        assert visit.device.commands() == []  # терминал заново не занимали

        card = StaffClient(http).claim()
        assert card["results"]["blood_pressure"] == HIGH
        assert {"bp_high", "bp_repeat_missed"} <= {flag["code"] for flag in card["flags"]}
        assert "video_missing" not in {flag["code"] for flag in card["flags"]}


def test_failed_measurement_does_not_use_up_a_repeat(server_factory):  # noqa: ANN001
    server = server_factory(bp_repeat_min_s=0)
    with httpx.Client(base_url=server.url, timeout=30) as http:
        visit = Visit(http)
        assert visit.measure("blood_pressure", HIGH)["status"] == "repeat"
        # Повторное измерение сорвалось по вине прибора — это не «использованный повтор».
        ok(visit.start("blood_pressure"))
        visit.device.expect("run_step")
        ok(visit.device.post(f"/exams/{visit.id}/steps/blood_pressure/failed", {"code": "cuff", "message": "Манжета"}))
        step = visit.step("blood_pressure")
        assert step["status"] == "failed" and step["repeats"] == 1 and step["failures"] == 1
        again = visit.measure("blood_pressure", STILL_HIGH)
        assert again["status"] == "repeat" and again["repeats"] == 1
        assert visit.measure("blood_pressure", FINE)["status"] == "done"
