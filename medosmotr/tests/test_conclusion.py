"""Записи в журнал осмотров — дословно по пункту 23 приказа Минздрава России от 30.05.2023 № 266н.

Предрейсовый и предсменный осмотр заканчиваются допуском к работе; послерейсовый и послесменный
«к работе» не допускают, а фиксируют, выявлены ли признаки воздействия вредных факторов. Эти
формулировки подписывает медработник, поэтому их проверяем отдельно.
"""

from __future__ import annotations

from medosmotr_server import conclusion

PRE_ADMITTED = "прошел предсменный (предрейсовый) медицинский осмотр, к исполнению трудовых обязанностей допущен"
PRE_REFUSED = "прошел предсменный (предрейсовый) медицинский осмотр, к исполнению трудовых обязанностей НЕ допущен"
POST_PASSED = "прошел послесменный, послерейсовый медицинский осмотр"
POST_SIGNS = "прошел послесменный, послерейсовый медицинский осмотр, выявлены признаки"


def test_pre_trip_and_pre_shift_admit_to_work():
    assert conclusion.journal_record("pre_trip", "admitted", []) == PRE_ADMITTED
    assert conclusion.journal_record("pre_shift", "admitted", []) == PRE_ADMITTED


def test_pre_refusal_lists_reasons():
    record = conclusion.journal_record("pre_trip", "not_admitted", ["alcohol", "complaints"])
    assert record.startswith(PRE_REFUSED + ": ")
    assert "положительный результат на алкоголь" in record
    assert "жалобы на состояние здоровья" in record


def test_post_trip_and_post_shift_record_absence_of_signs():
    # После рейса/смены — не «допущен», а «осмотр пройден», без упоминания допуска к работе.
    assert conclusion.journal_record("post_trip", "admitted", []) == POST_PASSED
    assert conclusion.journal_record("post_shift", "admitted", []) == POST_PASSED


def test_post_refusal_names_the_signs():
    record = conclusion.journal_record("post_trip", "not_admitted", ["intoxication_signs"], comment="шаткая походка")
    assert record.startswith(POST_SIGNS + ": ")
    assert "признаки опьянения" in record
    assert "шаткая походка" in record


def test_post_refusal_without_reasons_keeps_the_base_wording():
    assert conclusion.journal_record("post_shift", "not_admitted", []) == POST_SIGNS
