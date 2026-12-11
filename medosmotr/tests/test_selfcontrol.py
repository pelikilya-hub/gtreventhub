"""Самоконтроль терминала: условия в помещении, корпус, часы, программа.

Постановление Правительства № 866, п. 3 «в»: изделие само контролирует свою
целостность, программное обеспечение, актуальность поверки и условия эксплуатации.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

import httpx
import pytest

from helpers import DeviceClient, DriverClient, StaffClient, err, ok, run_exam
from medosmotr_server.security import normalize_snils

ROOM = {"ambient_c": 22.5, "humidity_pct": 45.0, "lux": 420.0, "case_closed": True, "clock_synced": True}


def test_conditions_reach_the_medic_and_the_signed_conclusion(http):
    device = DeviceClient(http)
    device.state = {"sw_version": "0.1.0", "sw_checksum": "ab" * 32, "model": "прототип", "conditions": ROOM}
    driver = DriverClient(http).login()
    exam_id = run_exam(http, device, driver)

    # После осмотра терминал обновили и перенесли в холодный тамбур — осмотр помнит, каким тот был.
    device.state = {"sw_version": "0.2.0", "sw_checksum": "cd" * 32, "conditions": {**ROOM, "ambient_c": 12.0}}
    device.heartbeat(device_time=datetime.now(timezone.utc).isoformat())

    medic = StaffClient(http)
    card = medic.claim()
    assert card["id"] == exam_id
    assert card["device"]["sw_version"] == "0.1.0" and card["device"]["model"] == "прототип"
    seen = card["device"]["conditions"]
    assert {key: seen[key] for key in ROOM} == ROOM

    draft = ok(medic.post(f"/api/medic/exams/{exam_id}/decision/prepare", {"decision": "admitted"}))
    signed = json.loads(draft["payload"])["device"]
    assert signed["sw_version"] == "0.1.0" and signed["sw_checksum"] == "ab" * 32
    assert signed["conditions"]["lux"] == 420.0 and signed["conditions"]["case_closed"] is True

    admin = StaffClient(http, "admin", "admin12345")
    row = ok(admin.get("/api/admin/devices"))["items"][0]
    assert row["sw_version"] == "0.2.0" and row["sw_checksum"] == "cd" * 32
    assert row["conditions"]["ambient_c"] == 12.0
    assert abs(row["conditions"]["clock_skew_s"]) < 5
    assert row["blocked"] is None


def test_open_case_stops_the_terminal(http):
    device = DeviceClient(http)
    token = device.pairing_token()

    reply = device.heartbeat(conditions={**ROOM, "case_closed": False})
    assert reply["blocked"]["code"] == "case_open" and reply["pairing"] is None
    # Код из QR, показанный до вскрытия, тоже перестаёт действовать.
    driver = DriverClient(http).login()
    err(driver.post("/exams", {"token": token, "kind": "pre_trip"}), 410, "pairing_expired")

    reply = device.heartbeat(conditions=ROOM)
    assert reply["blocked"] is None and reply["pairing"]["token"]


@pytest.mark.parametrize(
    ("change", "word"),
    [
        ({"ambient_c": 4.5}, "Температура в помещении 4,5 °C"),
        ({"ambient_c": 41.0}, "Температура в помещении 41,0 °C"),
        ({"humidity_pct": 93.0}, "Влажность в помещении 93 %"),
        ({"lux": 30.0}, "Освещённость 30 лк"),
    ],
)
def test_room_out_of_range_stops_the_terminal(http, change, word):
    device = DeviceClient(http)
    reply = device.heartbeat(conditions={**ROOM, **change}, need_pairing=True)
    assert reply["blocked"]["code"] == "conditions_out_of_range", reply
    assert word in reply["blocked"]["message"]
    assert reply["pairing"] is None


def test_prototype_without_sensors_keeps_working(http):
    reply = DeviceClient(http).heartbeat(need_pairing=True)
    assert reply["blocked"] is None and reply["pairing"]["token"]


def test_conditions_are_required_in_production(server_factory):
    """Боевой режим: без сведений об условиях в помещении QR-код не выдаётся."""
    with httpx.Client(base_url=server_factory(require_conditions=True).url, timeout=30) as http:
        device = DeviceClient(http)
        reply = device.heartbeat(need_pairing=True)
        assert reply["blocked"]["code"] == "conditions_unknown"
        reply = device.heartbeat(need_pairing=True, conditions={"ambient_c": 22.0, "humidity_pct": 40.0})
        assert reply["blocked"]["code"] == "conditions_unknown"
        assert "освещённости" in reply["blocked"]["message"] and "корпуса" in reply["blocked"]["message"]
        assert device.heartbeat(need_pairing=True, conditions=ROOM)["blocked"] is None


def test_wrong_clock_stops_the_terminal(http):
    device = DeviceClient(http)
    late = datetime.now(timezone.utc) - timedelta(minutes=10)
    reply = device.heartbeat(device_time=late.isoformat(), need_pairing=True)
    assert reply["blocked"]["code"] == "clock_skew" and "600 с" in reply["blocked"]["message"]

    reply = device.heartbeat(device_time=datetime.now(timezone.utc).isoformat(), need_pairing=True)
    assert reply["blocked"] is None
    err(
        device.post("/heartbeat", {"device_time": "2026-12-10T08:00:00"}),
        422,
        "bad_time",
    )


def test_only_released_software_is_accepted(server_factory):
    released = {"0.1.0": "ab" * 32}
    with httpx.Client(base_url=server_factory(device_sw_allowed=released).url, timeout=30) as http:
        device = DeviceClient(http)
        reply = device.heartbeat(sw_version="0.1.0", sw_checksum="ab" * 32, need_pairing=True)
        assert reply["blocked"] is None and reply["pairing"]["token"]
        # Файлы программы изменены — сумма другая.
        reply = device.heartbeat(sw_version="0.1.0", sw_checksum="ff" * 32, need_pairing=True)
        assert reply["blocked"]["code"] == "software_mismatch" and reply["pairing"] is None
        # Версия, которой нет среди выпущенных, и терминал, который сумму не прислал.
        assert device.heartbeat(sw_version="9.9.9", sw_checksum="ab" * 32)["blocked"]["code"] == "software_mismatch"
        assert device.heartbeat(sw_version="0.1.0")["blocked"]["code"] == "software_mismatch"


SIMULATED = [{"kind": "alcohol", "driver": "sim", "model": "Эмулятор"}]


def test_simulated_instruments_are_refused_outside_development(server_factory):
    real = [{"kind": "alcohol", "driver": "ze29a", "model": "Алкотестер"}]
    with httpx.Client(base_url=server_factory(dev_mode=False).url, timeout=30) as http:
        device = DeviceClient(http)
        assert device.heartbeat(instruments=SIMULATED, need_pairing=True)["blocked"]["code"] == "simulator"
        assert device.heartbeat(instruments=real, need_pairing=True)["blocked"] is None


def test_camera_showing_a_clip_instead_of_a_person_is_refused_too(server_factory):
    # Камера, которая показывает тестовую картинку или ролик из файла, называет себя эмулятором:
    # иначе вместо человека у терминала можно было бы показать запись.
    fake_camera = [
        {"kind": "alcohol", "driver": "ze29a", "model": "Алкотестер"},
        {"kind": "camera", "driver": "sim", "model": ""},
    ]
    with httpx.Client(base_url=server_factory(dev_mode=False).url, timeout=30) as http:
        assert (
            DeviceClient(http).heartbeat(instruments=fake_camera, need_pairing=True)["blocked"]["code"] == "simulator"
        )


def test_simulated_instruments_can_be_allowed_on_a_stand(server_factory):
    with httpx.Client(base_url=server_factory(dev_mode=False, allow_simulators=True).url, timeout=30) as http:
        assert DeviceClient(http).heartbeat(instruments=SIMULATED, need_pairing=True)["blocked"] is None


def test_faulty_room_sensor_stops_the_terminal(http):
    device = DeviceClient(http)
    broken = [{"kind": "environment", "driver": "i2c", "ok": False, "detail": "не отвечает: датчик освещённости"}]
    reply = device.heartbeat(instruments=broken, need_pairing=True)
    assert reply["blocked"] == {"code": "instrument_fault", "message": "Неисправность: датчики помещения"}


# ------------------------------------------------------------------ СНИЛС


def test_snils_control_number():
    assert normalize_snils("112-233-445 95") == "11223344595"
    assert normalize_snils("11223344595") == "11223344595"
    assert normalize_snils("112-233-445 96") is None, "контрольное число не сходится"
    assert normalize_snils("087-654-303 00") == "08765430300", "сумма 100 даёт контрольное число 00"
    assert normalize_snils("123") is None
    assert normalize_snils("") is None


def test_snils_and_licence_are_kept_and_signed(http):
    admin = StaffClient(http, "admin", "admin12345")
    org_id = ok(admin.get("/api/admin/organizations"))["items"][0]["id"]
    person = {"org_id": org_id, "full_name": "Сидоров Олег Петрович", "phone": "+7 999 000-00-77"}

    err(admin.post("/api/admin/employees", {**person, "snils": "112-233-445 96"}), 422, "bad_snils")
    created = ok(
        admin.post("/api/admin/employees", {**person, "snils": "112-233-445 95", "license_no": "99 99  123456"})
    )
    assert created["snils"] == "11223344595" and created["license_no"] == "99 99 123456"

    err(
        http.patch(f"/api/admin/employees/{created['id']}", json={"snils": "1"}, headers=admin.headers),
        422,
        "bad_snils",
    )
    patched = ok(
        http.patch(f"/api/admin/employees/{created['id']}", json={"license_no": "77 01 654321"}, headers=admin.headers)
    )
    assert patched["license_no"] == "77 01 654321" and patched["snils"] == "11223344595"

    device = DeviceClient(http)
    driver = DriverClient(http, phone="+79990000077").login()
    exam_id = run_exam(http, device, driver)
    medic = StaffClient(http)
    assert medic.claim()["id"] == exam_id
    draft = ok(medic.post(f"/api/medic/exams/{exam_id}/decision/prepare", {"decision": "admitted"}))
    signed = json.loads(draft["payload"])
    assert signed["employee"]["snils"] == "11223344595" and signed["employee"]["license_no"] == "77 01 654321"
    assert "snils" in signed["medic"]

    staff = {"login": "medic2", "password": "medic2-pass", "full_name": "Орлова Мария Ивановна", "role": "medic"}
    err(admin.post("/api/admin/staff", {**staff, "snils": "000"}), 422, "bad_snils")
    ok(admin.post("/api/admin/staff", {**staff, "snils": "112-233-445 95"}))
    listed = {u["login"]: u for u in ok(admin.get("/api/admin/staff"))["items"]}
    assert listed["medic2"]["snils"] == "11223344595"
