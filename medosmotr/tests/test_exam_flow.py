"""Сквозной сценарий осмотра через HTTP: терминал, водитель, медработник."""

from __future__ import annotations

import threading
import time

import httpx

from helpers import DeviceClient, DriverClient, StaffClient, err, ok, run_exam


def test_full_exam_admitted(http):  # noqa: ANN001
    device = DeviceClient(http)
    driver = DriverClient(http).login()

    token = device.pairing_token()
    info = ok(http.post("/api/driver/pair", json={"token": token}))
    assert info["device"]["serial"] == "T-TEST"

    exam = driver.create_exam(token)
    exam_id = exam["id"]
    assert exam["state"] == "in_progress" and not exam["device_ready"]
    assert [s["kind"] for s in exam["steps"]] == ["alcohol", "blood_pressure", "temperature"]

    # Пока идёт осмотр, QR на терминале не показывается.
    assert device.heartbeat()["pairing"] is None

    start = device.expect("start_exam")
    assert start["payload"]["employee_name"] == "Иванов И. И."
    device.started(exam_id)
    assert driver.exam(exam_id)["device_ready"]

    ok(driver.post(f"/exams/{exam_id}/complaints", {"has_complaints": False}))

    ok(driver.post(f"/exams/{exam_id}/steps/alcohol/start"))
    assert device.expect("run_step")["payload"] == {"kind": "alcohol", "attempt": 1}
    ok(device.post(f"/exams/{exam_id}/steps/alcohol/progress", {"stage": "blow", "message": "Дуйте", "percent": 40}))
    view = driver.exam(exam_id)
    assert view["steps"][0]["status"] == "running" and view["steps"][0]["progress"]["percent"] == 40
    ok(device.measure(exam_id, "alcohol", {"mg_per_l": 0.0}))

    ok(driver.post(f"/exams/{exam_id}/steps/blood_pressure/start"))
    device.expect("run_step")
    ok(device.measure(exam_id, "blood_pressure", {"systolic": 124, "diastolic": 81, "pulse": 70}))

    ok(driver.post(f"/exams/{exam_id}/steps/temperature/start"))
    device.expect("run_step")
    ok(device.measure(exam_id, "temperature", {"celsius": 36.5}))

    view = driver.exam(exam_id)
    assert view["state"] == "finishing"
    assert view["steps"][1]["result"] == {"systolic": 124, "diastolic": 81, "pulse": 70}

    device.expect("finish_exam")
    medic = StaffClient(http)
    assert medic.claim() is None, "без видео осмотр в очередь ещё не попал"
    video_id = device.upload(exam_id, "video", "video/mp4", b"\x00\x00\x00\x18ftypmp42-not-a-real-video")
    assert driver.exam(exam_id)["state"] == "awaiting_medic"

    queue = ok(medic.get("/api/medic/queue"))
    assert queue["waiting"] == 1
    card = medic.claim()
    assert card["id"] == exam_id and card["state"] == "in_review"
    assert card["employee"]["full_name"] == "Иванов Иван Иванович"
    assert card["flags"] == []
    assert card["video_ready"] and card["media"][0]["id"] == video_id
    # Ссылка на видео подписана и работает без заголовка авторизации.
    media = http.get(card["media"][0]["url"])
    assert media.status_code == 200 and media.content.startswith(b"\x00\x00\x00\x18ftyp")
    assert http.get(card["media"][0]["url"].replace("sig=", "sig=0")).status_code == 403

    done = medic.decide(exam_id, "admitted")
    assert done["state"] == "completed" and done["decision"]["result"] == "admitted"
    assert done["decision"]["signature_format"] == "dev-hmac"

    result = driver.exam(exam_id)
    assert result["decision"]["result"] == "admitted"
    assert result["decision"]["medic_name"] == "Кузнецова Елена Викторовна"
    assert result["decision"]["conclusion_no"]
    assert device.expect("show_result")["payload"]["result"] == "admitted"

    # Терминал снова свободен и показывает новый QR.
    assert device.heartbeat(need_pairing=True)["pairing"]["token"]


def test_examinee_acknowledges_the_conclusion(http):  # noqa: ANN001
    device = DeviceClient(http)
    driver = DriverClient(http).login()
    exam_id = run_exam(http, device, driver)
    medic = StaffClient(http)
    medic.claim()
    done = medic.decide(exam_id, "admitted")
    assert done["state"] == "completed"
    # Пока работник не подтвердил ознакомление — в заключении это видно и у него, и у медработника.
    assert done["decision"]["acknowledged_at"] is None
    assert driver.exam(exam_id)["decision"]["acknowledged_at"] is None

    acked = ok(driver.post(f"/exams/{exam_id}/acknowledge"))
    assert acked["decision"]["acknowledged_at"] is not None
    # Повторное нажатие ничего не меняет (идемпотентно).
    again = ok(driver.post(f"/exams/{exam_id}/acknowledge"))
    assert again["decision"]["acknowledged_at"] == acked["decision"]["acknowledged_at"]

    # Чужой осмотр подтвердить нельзя — он неотличим от несуществующего.
    other = DriverClient(http, phone="+79990000002").login()
    err(other.post(f"/exams/{exam_id}/acknowledge"), 404, "not_found")

    # В журнале администратора видно, что работник ознакомлен.
    admin = StaffClient(http, login="admin", password="admin12345")
    row = next(item for item in ok(admin.get("/api/admin/exams"))["items"] if item["id"] == exam_id)
    assert row["examinee_ack_local"]


def test_acknowledge_rejected_before_completion(http):  # noqa: ANN001
    device = DeviceClient(http)
    driver = DriverClient(http).login()
    exam_id = run_exam(http, device, driver)  # осмотр в очереди медработника, ещё не завершён
    err(driver.post(f"/exams/{exam_id}/acknowledge"), 409, "wrong_state")


def test_qr_token_is_single_use_and_rotates(http):  # noqa: ANN001
    device = DeviceClient(http)
    ivanov = DriverClient(http, "+79990000001").login()
    petrov = DriverClient(http, "+79990000002").login()

    token = device.pairing_token()
    ivanov.create_exam(token)
    err(petrov.post("/exams", {"token": token}), 410, "pairing_expired")
    err(http.post("/api/driver/pair", json={"token": "x" * 22}), 410, "pairing_expired")


def test_previous_qr_stays_valid_after_rotation(http):  # noqa: ANN001
    device = DeviceClient(http)
    driver = DriverClient(http).login()
    old = device.pairing_token()
    new = device.pairing_token()
    assert old != new
    # Человек успел сфотографировать прежний код за секунду до смены — он ещё годится.
    assert driver.create_exam(old)["state"] == "in_progress"


def test_abnormal_values_are_flagged_and_reason_required(http):  # noqa: ANN001
    device = DeviceClient(http)
    driver = DriverClient(http).login()
    exam_id = run_exam(
        http,
        device,
        driver,
        {"alcohol": {"mg_per_l": 0.31}, "blood_pressure": {"systolic": 168, "diastolic": 102, "pulse": 104}},
        complaints=True,
    )
    medic = StaffClient(http)
    card = medic.claim()
    codes = {f["code"] for f in card["flags"]}
    assert {"alcohol_positive", "bp_high", "pulse_high", "complaints"} <= codes

    err(
        medic.post(f"/api/medic/exams/{exam_id}/decision/prepare", {"decision": "not_admitted"}),
        422,
        "reason_required",
    )
    done = medic.decide(exam_id, "not_admitted", ["alcohol", "bp"])
    assert done["decision"]["result"] == "not_admitted"
    titles = [r["title"] for r in driver.exam(exam_id)["decision"]["reasons"]]
    assert titles == ["Положительный результат на алкоголь", "Артериальное давление вне нормы"]


def test_no_video_blocks_admission_but_not_refusal(http):  # noqa: ANN001
    device = DeviceClient(http)
    driver = DriverClient(http).login()
    exam_id = run_exam(http, device, driver, video=None)
    medic = StaffClient(http)
    card = medic.claim()
    assert not card["video_ready"]
    assert "video_missing" in {f["code"] for f in card["flags"]}
    err(
        medic.post(f"/api/medic/exams/{exam_id}/decision/prepare", {"decision": "admitted"}),
        409,
        "video_required",
    )
    assert medic.decide(exam_id, "not_admitted", ["no_video"])["state"] == "completed"


def test_late_video_clears_the_flag(http):  # noqa: ANN001
    device = DeviceClient(http)
    driver = DriverClient(http).login()
    exam_id = run_exam(http, device, driver, video=None)
    medic = StaffClient(http)
    assert "video_missing" in {f["code"] for f in medic.claim()["flags"]}
    device.upload(exam_id, "video", "video/mp4", b"late-video")
    card = ok(medic.get(f"/api/medic/exams/{exam_id}"))
    assert card["video_ready"] and card["flags"] == []
    assert medic.decide(exam_id, "admitted")["decision"]["result"] == "admitted"


def test_failed_measurement_can_be_retried_then_cancels(http):  # noqa: ANN001
    device = DeviceClient(http)
    driver = DriverClient(http).login()
    exam = driver.create_exam(device.pairing_token())
    exam_id = exam["id"]
    device.expect("start_exam")
    device.started(exam_id)

    for attempt in (1, 2, 3):
        ok(driver.post(f"/exams/{exam_id}/steps/alcohol/start"))
        assert device.expect("run_step")["payload"]["attempt"] == attempt
        ok(device.post(f"/exams/{exam_id}/steps/alcohol/failed", {"code": "weak_blow", "message": "Слабый выдох"}))
        view = driver.exam(exam_id)
        if attempt < 3:
            assert view["state"] == "in_progress"
            assert view["steps"][0]["status"] == "failed" and view["steps"][0]["error"] == "Слабый выдох"

    assert view["state"] == "cancelled" and view["cancel_reason"] == "measurement_failed"
    assert device.expect("cancel_exam")["payload"]["reason"] == "measurement_failed"
    # После отмены терминал свободен.
    device.exam_id = None
    assert device.heartbeat(need_pairing=True)["pairing"]["token"]


def test_device_rejects_garbage_measurement(http):  # noqa: ANN001
    device = DeviceClient(http)
    driver = DriverClient(http).login()
    exam_id = driver.create_exam(device.pairing_token())["id"]
    device.expect("start_exam")
    device.started(exam_id)
    ok(driver.post(f"/exams/{exam_id}/steps/blood_pressure/start"))
    device.expect("run_step")
    err(
        device.measure(exam_id, "blood_pressure", {"systolic": 80, "diastolic": 120, "pulse": 70}),
        422,
        "bad_measurement",
    )
    err(device.measure(exam_id, "temperature", {"celsius": 36.6}), 409, "step_not_running")
    # Шаг остался в работе: корректное значение принимается.
    ok(device.measure(exam_id, "blood_pressure", {"systolic": 120, "diastolic": 80, "pulse": 70}))


def test_step_rules(http):  # noqa: ANN001
    device = DeviceClient(http)
    driver = DriverClient(http).login()
    exam_id = driver.create_exam(device.pairing_token())["id"]
    err(driver.post(f"/exams/{exam_id}/steps/alcohol/start"), 409, "device_not_ready")
    device.expect("start_exam")
    device.started(exam_id)
    ok(driver.post(f"/exams/{exam_id}/steps/alcohol/start"))
    err(driver.post(f"/exams/{exam_id}/steps/temperature/start"), 409, "step_running")
    device.expect("run_step")
    ok(device.measure(exam_id, "alcohol", {"mg_per_l": 0}))
    err(driver.post(f"/exams/{exam_id}/steps/alcohol/start"), 409, "step_done")
    err(driver.post(f"/exams/{exam_id}/steps/pulse_oximeter/start"), 404, "unknown_step")


def test_exams_are_private(http):  # noqa: ANN001
    device = DeviceClient(http)
    ivanov = DriverClient(http, "+79990000001").login()
    petrov = DriverClient(http, "+79990000002").login()
    exam_id = ivanov.create_exam(device.pairing_token())["id"]

    assert petrov.http.get(f"/api/driver/exams/{exam_id}", headers=petrov.headers).status_code == 404
    err(petrov.post(f"/exams/{exam_id}/cancel"), 404, "not_found")
    assert http.get(f"/api/driver/exams/{exam_id}").status_code == 401
    assert (
        http.post("/api/device/heartbeat", json={}, headers={"Authorization": "Device T-TEST:wrong"}).status_code == 401
    )
    # Водительский токен не открывает кабинет медработника, и наоборот.
    assert http.get("/api/medic/queue", headers=ivanov.headers).status_code == 401
    medic = StaffClient(http)
    assert http.get("/api/admin/exams", headers=medic.headers).status_code == 403
    assert http.get(f"/api/driver/exams/{exam_id}", headers=medic.headers).status_code == 401


def test_driver_restart_supersedes_unfinished_exam(http):  # noqa: ANN001
    device = DeviceClient(http)
    driver = DriverClient(http).login()
    first = driver.create_exam(device.pairing_token())["id"]
    device.expect("start_exam")
    device.started(first)
    ok(driver.post(f"/exams/{first}/cancel"))
    assert device.expect("cancel_exam")["exam_id"] == first
    device.exam_id = None

    second = driver.create_exam(device.pairing_token())["id"]
    assert second != first
    assert ok(http.get("/api/driver/me", headers=driver.headers))["open_exam_id"] == second


def test_device_restart_cancels_running_exam(server_factory):  # noqa: ANN001
    server = server_factory(device_lost_exam_grace_s=0.5)
    with httpx.Client(base_url=server.url, timeout=30) as http:
        device = DeviceClient(http)
        driver = DriverClient(http).login()
        exam_id = driver.create_exam(device.pairing_token())["id"]
        device.expect("start_exam")
        device.started(exam_id)
        device.exam_id = None
        # Сообщение, отправленное терминалом до начала осмотра и опоздавшее в пути, осмотр не срывает.
        assert device.heartbeat()["busy"]
        assert driver.exam(exam_id)["state"] == "in_progress"
        # А вот если терминал и дальше не знает про осмотр — он перезагрузился.
        time.sleep(0.6)
        beat = device.heartbeat(need_pairing=True)
        assert beat["pairing"]["token"] and not beat["busy"]
        view = driver.exam(exam_id)
        assert view["state"] == "cancelled" and view["cancel_reason"] == "device_restarted"


def test_two_medics_never_get_the_same_exam(http):  # noqa: ANN001
    device = DeviceClient(http)
    first = run_exam(http, device, DriverClient(http, "+79990000001").login())
    second = run_exam(http, device, DriverClient(http, "+79990000002").login())

    admin = StaffClient(http, "admin", "admin12345")
    ok(
        admin.post(
            "/api/admin/staff",
            {"login": "medic2", "password": "medic2-pass", "full_name": "Орлов Олег Петрович", "role": "medic"},
        )
    )
    medic_a = StaffClient(http)
    medic_b = StaffClient(http, "medic2", "medic2-pass")

    results: dict[str, str | None] = {}

    def claim(name: str, medic: StaffClient) -> None:
        card = medic.claim()
        results[name] = card["id"] if card else None

    threads = [threading.Thread(target=claim, args=(n, m)) for n, m in (("a", medic_a), ("b", medic_b))]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert set(results.values()) == {first, second}
    # Повторный запрос отдаёт тот же осмотр, а не следующий.
    assert medic_a.claim()["id"] == results["a"]
    # Чужой осмотр решить нельзя.
    err(
        medic_a.post(f"/api/medic/exams/{results['b']}/decision/prepare", {"decision": "admitted"}),
        409,
        "not_yours",
    )
    # Возврат в очередь: осмотр достаётся коллеге после того, как тот закончит свой.
    ok(medic_a.post(f"/api/medic/exams/{results['a']}/release"))
    medic_b.decide(results["b"], "admitted")
    assert medic_b.claim()["id"] == results["a"]


def test_signed_payload_cannot_go_stale(http):  # noqa: ANN001
    device = DeviceClient(http)
    driver = DriverClient(http).login()
    exam_id = run_exam(http, device, driver)
    medic = StaffClient(http)
    medic.claim()
    first = ok(medic.post(f"/api/medic/exams/{exam_id}/decision/prepare", {"decision": "admitted"}))
    assert '"result":"admitted"' in first["payload"] and "Иванов Иван Иванович" in first["payload"]
    time.sleep(0.01)
    second = ok(
        medic.post(f"/api/medic/exams/{exam_id}/decision/prepare", {"decision": "not_admitted", "reasons": ["other"]})
    )
    assert second["sha256"] != first["sha256"]
    # Подписать можно только последнюю сформированную редакцию.
    err(
        medic.post(f"/api/medic/exams/{exam_id}/decision/commit", {"payload_sha256": first["sha256"]}),
        409,
        "stale_payload",
    )
    done = ok(medic.post(f"/api/medic/exams/{exam_id}/decision/commit", {"payload_sha256": second["sha256"]}))
    assert done["decision"]["result"] == "not_admitted"


def test_long_poll_wakes_up_immediately(http, server):  # noqa: ANN001
    device = DeviceClient(http)
    driver = DriverClient(http).login()
    exam = driver.create_exam(device.pairing_token())
    exam_id, version = exam["id"], exam["version"]

    def later() -> None:
        time.sleep(0.4)
        import httpx

        with httpx.Client(base_url=server.url, timeout=10) as other:
            DeviceClient(other).started(exam_id)

    threading.Thread(target=later).start()
    began = time.monotonic()
    view = driver.exam(exam_id, v=version, wait=10)
    elapsed = time.monotonic() - began
    assert view["device_ready"] and view["version"] > version
    assert 0.3 < elapsed < 2.0, f"долгий запрос вернулся через {elapsed:.2f} с"

    # А без изменений честно ждёт указанное время.
    began = time.monotonic()
    same = driver.exam(exam_id, v=view["version"], wait=1)
    assert same["version"] == view["version"] and 0.9 < time.monotonic() - began < 2.5


def test_otp_attempts_are_limited(http):  # noqa: ANN001
    phone = "+79990000003"
    code = ok(http.post("/api/driver/auth/code", json={"phone": phone}))["dev_code"]
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(5):
        err(http.post("/api/driver/auth/verify", json={"phone": phone, "code": wrong}), 401, "bad_code")
    # Попытки исчерпаны: теперь не подходит и верный код.
    err(http.post("/api/driver/auth/verify", json={"phone": phone, "code": code}), 401, "bad_code")
    # Незнакомый номер получает тот же ответ, что и знакомый, но кода не будет.
    unknown = ok(http.post("/api/driver/auth/code", json={"phone": "+79995550000"}))
    assert unknown["sent"] is True and "dev_code" not in unknown


def test_journal_and_csv(http):  # noqa: ANN001
    device = DeviceClient(http)
    driver = DriverClient(http).login()
    exam_id = run_exam(http, device, driver)
    medic = StaffClient(http)
    medic.claim()
    medic.decide(exam_id, "admitted")

    admin = StaffClient(http, "admin", "admin12345")
    journal = ok(admin.get("/api/admin/exams"))
    assert journal["total"] == 1
    row = journal["items"][0]
    assert row["decision_title"] == "Допущен" and row["medic_name"] == "Кузнецова Елена Викторовна"
    # Формулировка записи — дословно из пункта 23 Порядка (приказ Минздрава № 266н).
    assert (
        row["record"]
        == "прошел предсменный (предрейсовый) медицинский осмотр, к исполнению трудовых обязанностей допущен"
    )

    export = admin.get("/api/admin/exams.csv")
    assert export.status_code == 200
    text = export.content.decode("utf-8-sig")
    header, line = text.strip().split("\r\n")
    assert header.startswith("Дата и время осмотра;Вид осмотра;ФИО")
    assert "Иванов Иван Иванович" in line and ";0,00;122/78;68;36,6;" in line and ";Допущен;" in line

    stats = ok(admin.get("/api/admin/stats"))
    assert stats["today_total"] == 1 and stats["admitted"] == 1 and stats["devices_online"] == 1
