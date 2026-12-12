"""Текст заключения и его подпись.

Медработник подписывает не «кнопку», а конкретный набор байтов: кто осмотрен,
чем и что измерено, хеши видео, решение. Сервер формирует этот текст, отдаёт
в браузер, там он подписывается УКЭП, подпись возвращается и хранится рядом.
Любое изменение данных после подписания делает подпись недействительной.
"""

from __future__ import annotations

import hashlib
import hmac
import json
from typing import Any

DOC_TYPE = "medosmotr.conclusion/v1"

DECISIONS = ("admitted", "not_admitted")

REASONS: dict[str, str] = {
    "alcohol": "Положительный результат на алкоголь",
    "intoxication_signs": "Признаки опьянения",
    "bp": "Артериальное давление вне нормы",
    "pulse": "Пульс вне нормы",
    "temperature": "Повышенная температура",
    "complaints": "Жалобы на состояние здоровья",
    "identity": "Личность не подтверждена",
    "procedure": "Нарушен порядок прохождения осмотра",
    "no_video": "Нет видеозаписи осмотра",
    "other": "Другое",
}


# Записи в журнале — дословно по пункту 23 Порядка, утверждённого приказом Минздрава России
# от 30.05.2023 № 266н. Менять формулировки по вкусу нельзя: именно их подписывает медработник.
ORDER = "приказ Минздрава России от 30.05.2023 № 266н"
_PRE_KINDS = ("pre_trip", "pre_shift")
_RECORDS: dict[tuple[bool, str], str] = {
    (True, "admitted"): "прошел предсменный (предрейсовый) медицинский осмотр, "
    "к исполнению трудовых обязанностей допущен",
    (True, "not_admitted"): "прошел предсменный (предрейсовый) медицинский осмотр, "
    "к исполнению трудовых обязанностей НЕ допущен",
    (False, "admitted"): "прошел послесменный, послерейсовый медицинский осмотр",
    (False, "not_admitted"): "прошел послесменный, послерейсовый медицинский осмотр, выявлены признаки",
}


def journal_record(kind: str, decision: str, reasons: list[str], comment: str = "") -> str:
    """Запись в журнал осмотров. При недопуске — с перечнем выявленных признаков, как требует Порядок."""
    text = _RECORDS[(kind in _PRE_KINDS, decision)]
    if decision != "not_admitted":
        return text
    signs = [REASONS.get(code, code) for code in reasons if code != "other"]
    if comment.strip():
        signs.append(comment.strip())
    if not signs:
        return text
    joined = "; ".join(sign[:1].lower() + sign[1:] for sign in signs)
    return f"{text}: {joined}"


def canonical(payload: dict[str, Any]) -> str:
    """Один и тот же объект всегда даёт одну и ту же строку — иначе подпись не сверить."""
    return json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def sha256_hex(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def dev_sign(secret: str, payload_text: str) -> str:
    """Заглушка подписи для разработки. Юридической силы не имеет."""
    return hmac.new(secret.encode(), payload_text.encode("utf-8"), hashlib.sha256).hexdigest()


def dev_verify(secret: str, payload_text: str, signature: str) -> bool:
    return hmac.compare_digest(dev_sign(secret, payload_text), signature)
