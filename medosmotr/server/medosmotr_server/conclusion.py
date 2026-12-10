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
