"""Индивидуальные нормы давления и пульса.

Медработник задаёт конкретному человеку персональные границы АД и пульса — например,
при устойчивой гипертонии, когда привычное для него давление по общим нормам считалось бы
отклонением. Границы сразу применяются к его осмотрам, которые ждут решения или уже открыты
у медработника: подсветка и список замечаний обновляются без перезагрузки страницы.
Порог алкоголя и температуры персонально не меняется.
"""

from __future__ import annotations

import threading
import time

import httpx

from helpers import DeviceClient, DriverClient, StaffClient, err, ok, run_exam

# Давление выше общей нормы, но в пределах разумного для «своего» повышенного фона.
HIGH = {"systolic": 164, "diastolic": 101, "pulse": 72}
COVERING = {"sys_max": 180, "dia_max": 110}


def _codes(card: dict) -> set[str]:
    return {flag["code"] for flag in card["flags"]}


def _high_exam(http: httpx.Client) -> tuple[str, StaffClient, dict]:
    """Довести осмотр с повышенным давлением до медработника и взять его в работу."""
    device = DeviceClient(http)
    driver = DriverClient(http).login()
    exam_id = run_exam(http, device, driver, {"blood_pressure": HIGH})
    medic = StaffClient(http)
    card = medic.claim()
    assert card["id"] == exam_id
    return exam_id, medic, card


def test_individual_norms_clear_the_deviation_live(server_factory):  # noqa: ANN001
    server = server_factory(bp_repeat_min_s=0)
    with httpx.Client(base_url=server.url, timeout=30) as http:
        exam_id, medic, card = _high_exam(http)
        assert "bp_high" in _codes(card)
        employee_id = card["employee"]["id"]
        assert card["employee"]["individual_norms"] == {}
        before = card["version"]

        # Персональные границы покрывают это давление → замечание bp_high уходит,
        # версия осмотра растёт (открытый у медработника экран перерисуется сам).
        ok(medic.put(f"/api/medic/employees/{employee_id}/norms", COVERING))
        card = ok(medic.get(f"/api/medic/exams/{exam_id}"))
        assert "bp_high" not in _codes(card)
        assert card["version"] > before
        assert card["employee"]["individual_norms"] == COVERING
        # Действующие в карточке границы — уже персональные.
        assert card["norms"]["sys_max"] == 180 and card["norms"]["dia_max"] == 110

        # Сброс к общим возвращает отклонение.
        middle = card["version"]
        ok(medic.put(f"/api/medic/employees/{employee_id}/norms", {}))
        card = ok(medic.get(f"/api/medic/exams/{exam_id}"))
        assert "bp_high" in _codes(card)
        assert card["version"] > middle
        assert card["employee"]["individual_norms"] == {}


def test_norms_change_wakes_an_open_card(server_factory):  # noqa: ANN001
    # Перепроверка базы — раз в 30 с, поэтому быстрый ответ возможен только благодаря
    # оповещению (тому же, что будит длинные запросы карточки у медработника).
    server = server_factory(bp_repeat_min_s=0, longpoll_db_recheck_s=30.0, longpoll_idle_recheck_s=30.0)
    with httpx.Client(base_url=server.url, timeout=40) as http:
        exam_id, medic, card = _high_exam(http)
        employee_id = card["employee"]["id"]
        version = card["version"]

        result: dict = {}

        def wait_card() -> None:
            result["card"] = ok(medic.get(f"/api/medic/exams/{exam_id}", v=version, wait=20))

        waiter = threading.Thread(target=wait_card, daemon=True)
        waiter.start()
        time.sleep(0.5)  # длинный запрос карточки уже висит

        asked = time.monotonic()
        ok(medic.put(f"/api/medic/employees/{employee_id}/norms", COVERING))
        waiter.join(timeout=10)
        assert not waiter.is_alive(), "карточка не вернулась после изменения норм"
        assert time.monotonic() - asked < 3, "изменение норм не разбудило открытую карточку вовремя"
        assert result["card"]["version"] > version
        assert "bp_high" not in _codes(result["card"])


def test_decided_exam_is_not_touched(server_factory):  # noqa: ANN001
    server = server_factory(bp_repeat_min_s=0)
    with httpx.Client(base_url=server.url, timeout=30) as http:
        exam_id, medic, card = _high_exam(http)
        employee_id = card["employee"]["id"]
        done = medic.decide(exam_id, "admitted")
        assert done["decision"]["result"] == "admitted"
        frozen = done["version"]

        # После подписи заключение заморожено: изменение норм его не пересчитывает.
        ok(medic.put(f"/api/medic/employees/{employee_id}/norms", COVERING))
        card = ok(medic.get(f"/api/medic/exams/{exam_id}"))
        assert card["version"] == frozen
        assert "bp_high" in _codes(card)


def test_lower_bound_must_be_below_upper(server_factory):  # noqa: ANN001
    server = server_factory(bp_repeat_min_s=0)
    with httpx.Client(base_url=server.url, timeout=30) as http:
        _exam_id, medic, card = _high_exam(http)
        employee_id = card["employee"]["id"]
        err(medic.put(f"/api/medic/employees/{employee_id}/norms", {"sys_min": 150, "sys_max": 120}), 422, "bad_norms")
        # Нормы человека не изменились.
        card = ok(medic.get(f"/api/medic/exams/{_exam_id}"))
        assert card["employee"]["individual_norms"] == {}


def test_values_out_of_range_are_rejected(server_factory):  # noqa: ANN001
    server = server_factory(bp_repeat_min_s=0)
    with httpx.Client(base_url=server.url, timeout=30) as http:
        _exam_id, medic, card = _high_exam(http)
        employee_id = card["employee"]["id"]
        err(medic.put(f"/api/medic/employees/{employee_id}/norms", {"sys_min": 10}), 422, "bad_request")


def test_norms_for_unknown_employee(server_factory):  # noqa: ANN001
    server = server_factory(bp_repeat_min_s=0)
    with httpx.Client(base_url=server.url, timeout=30) as http:
        medic = StaffClient(http)
        err(medic.put("/api/medic/employees/999999/norms", COVERING), 404, "not_found")
