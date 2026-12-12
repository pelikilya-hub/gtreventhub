"""Подсказки медработнику: что в осмотре выходит за границы нормы.

Это НЕ решение о допуске. Заключение выносит и подписывает медработник;
система только подсвечивает отклонения, чтобы их нельзя было пропустить.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any

from .config import Settings


@dataclass(frozen=True)
class Norms:
    sys_min: int
    sys_max: int
    dia_min: int
    dia_max: int
    pulse_min: int
    pulse_max: int
    temp_max_c: float
    alcohol_positive_mg_l: float

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


_INDIVIDUAL_KEYS = ("sys_min", "sys_max", "dia_min", "dia_max", "pulse_min", "pulse_max")


def norms_for(individual: dict[str, Any] | None, settings: Settings) -> Norms:
    """Общие границы плюс индивидуальные, заданные медработником для этого человека.

    Порог алкоголя и температуры индивидуально не меняется.
    """
    values: dict[str, Any] = {
        "sys_min": settings.sys_min,
        "sys_max": settings.sys_max,
        "dia_min": settings.dia_min,
        "dia_max": settings.dia_max,
        "pulse_min": settings.pulse_min,
        "pulse_max": settings.pulse_max,
        "temp_max_c": settings.temp_max_c,
        "alcohol_positive_mg_l": settings.alcohol_positive_mg_l,
    }
    for key in _INDIVIDUAL_KEYS:
        value = (individual or {}).get(key)
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            values[key] = int(value)
    return Norms(**values)


def _flag(code: str, severity: str, message: str) -> dict[str, str]:
    return {"code": code, "severity": severity, "message": message}


def _num(value: float) -> str:
    return f"{value:.2f}".replace(".", ",")


def bp_deviates(bp: dict[str, Any], norms: Norms) -> bool:
    """Давление или пульс вне нормы — по Порядку это повод для повторного измерения."""
    sys_v, dia_v, pulse = int(bp["systolic"]), int(bp["diastolic"]), int(bp["pulse"])
    return (
        not norms.sys_min <= sys_v <= norms.sys_max
        or not norms.dia_min <= dia_v <= norms.dia_max
        or not norms.pulse_min <= pulse <= norms.pulse_max
    )


def _bp_text(bp: dict[str, Any]) -> str:
    return f"{bp['systolic']}/{bp['diastolic']}, пульс {bp['pulse']}"


def evaluate(
    results: dict[str, Any],
    complaints: dict[str, Any] | None,
    failures: dict[str, int],
    norms: Norms,
    *,
    bp_history: list[dict[str, Any]] | None = None,
    bp_repeat_missed: bool = False,
) -> list[dict[str, str]]:
    """Список отклонений. severity: critical — основание не допускать, warning — обратить внимание.

    bp_history — все измерения давления по порядку, если их было больше одного.
    """
    flags: list[dict[str, str]] = []

    alcohol = results.get("alcohol")
    if alcohol is not None:
        value = float(alcohol["mg_per_l"])
        if value > norms.alcohol_positive_mg_l:
            flags.append(
                _flag(
                    "alcohol_positive",
                    "critical",
                    f"Алкоголь в выдыхаемом воздухе {_num(value)} мг/л — выше {_num(norms.alcohol_positive_mg_l)} мг/л",
                )
            )
        elif value > 0:
            flags.append(
                _flag("alcohol_trace", "warning", f"Алкоголь {_num(value)} мг/л — в пределах погрешности, но не ноль")
            )

    bp = results.get("blood_pressure")
    if bp is not None:
        sys_v, dia_v, pulse = int(bp["systolic"]), int(bp["diastolic"]), int(bp["pulse"])
        if sys_v > norms.sys_max or dia_v > norms.dia_max:
            flags.append(
                _flag(
                    "bp_high",
                    "critical",
                    f"Давление {sys_v}/{dia_v} выше нормы (до {norms.sys_max}/{norms.dia_max})",
                )
            )
        if sys_v < norms.sys_min or dia_v < norms.dia_min:
            flags.append(
                _flag(
                    "bp_low",
                    "critical",
                    f"Давление {sys_v}/{dia_v} ниже нормы (от {norms.sys_min}/{norms.dia_min})",
                )
            )
        if pulse > norms.pulse_max:
            flags.append(_flag("pulse_high", "critical", f"Пульс {pulse} выше нормы (до {norms.pulse_max})"))
        if pulse < norms.pulse_min:
            flags.append(_flag("pulse_low", "critical", f"Пульс {pulse} ниже нормы (от {norms.pulse_min})"))
        if bp.get("irregular_pulse"):
            flags.append(_flag("pulse_irregular", "warning", "Тонометр отметил нерегулярный пульс"))
        if bp_history and len(bp_history) > 1:
            flags.append(
                _flag(
                    "bp_repeated",
                    "warning",
                    "Давление измерялось повторно: " + " → ".join(_bp_text(item) for item in bp_history),
                )
            )
        if bp_repeat_missed:
            flags.append(
                _flag(
                    "bp_repeat_missed",
                    "warning",
                    "Повторное измерение давления не состоялось — учтён первый результат",
                )
            )

    temp = results.get("temperature")
    if temp is not None:
        value = float(temp["celsius"])
        if value > norms.temp_max_c:
            flags.append(
                _flag(
                    "temp_high",
                    "critical",
                    f"Температура {value:.1f} °C выше {norms.temp_max_c:.1f} °C".replace(".", ","),
                )
            )

    if complaints and complaints.get("has_complaints"):
        text = (complaints.get("text") or "").strip()
        flags.append(_flag("complaints", "warning", "Есть жалобы" + (f": {text}" if text else "")))

    for kind, count in failures.items():
        if count > 0:
            title = _STEP_TITLES.get(kind, kind)
            flags.append(_flag(f"retries_{kind}", "warning", f"{title}: неудачных попыток измерения — {count}"))

    return flags


_STEP_TITLES = {
    "alcohol": "Алкотест",
    "blood_pressure": "Давление",
    "temperature": "Температура",
}
