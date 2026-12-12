"""Жизненный цикл осмотра.

    in_progress ──► finishing ──► awaiting_medic ◄──► in_review ──► completed
        │               │
        ▼               ▼ (нет видео дольше finish_grace_s — уходит медику с пометкой)
    cancelled / expired

in_progress     водитель у терминала: жалобы и измерения
finishing       измерения собраны, терминал дописывает и отправляет видео
awaiting_medic  ждёт в очереди медработника
in_review       медработник открыл осмотр
completed       заключение подписано
"""

from __future__ import annotations

import asyncio
import json
import math
import secrets
from datetime import date, datetime, timedelta
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator
from sqlalchemy import delete, func, or_, select, update

from . import conclusion, rules
from .db import Ctx
from .errors import DomainError, not_found
from .models import (
    AuditEvent,
    AuthSession,
    Device,
    DeviceCommand,
    DeviceTask,
    Employee,
    Exam,
    ExamStep,
    Measurement,
    Media,
    Organization,
    OtpCode,
    StaffUser,
    utcnow,
)
from .security import hash_token
from .signature import normalize_thumbprint

EXAM_KINDS: dict[str, str] = {
    "pre_trip": "Предрейсовый",
    "post_trip": "Послерейсовый",
    "pre_shift": "Предсменный",
    "post_shift": "Послесменный",
}
STEP_KINDS = ("alcohol", "blood_pressure", "temperature")
MEASURING_KINDS = STEP_KINDS

CONSENT_VERSION = "2026-12"


# --------------------------------------------------------------------------
# Проверка данных измерений
# --------------------------------------------------------------------------


class _MeasurementData(BaseModel):
    # Прибор может прислать дополнительные поля (сырые данные) — сохраняем как есть.
    model_config = ConfigDict(extra="allow")


class AlcoholData(_MeasurementData):
    mg_per_l: float = Field(ge=0, le=5)


class BloodPressureData(_MeasurementData):
    systolic: int = Field(ge=50, le=300)
    diastolic: int = Field(ge=20, le=200)
    pulse: int = Field(ge=20, le=250)
    irregular_pulse: bool | None = None

    @model_validator(mode="after")
    def _systolic_above_diastolic(self) -> BloodPressureData:
        if self.systolic <= self.diastolic:
            raise ValueError("систолическое давление должно быть выше диастолического")
        return self


class TemperatureData(_MeasurementData):
    celsius: float = Field(ge=30, le=45)


_DATA_MODELS: dict[str, type[_MeasurementData]] = {
    "alcohol": AlcoholData,
    "blood_pressure": BloodPressureData,
    "temperature": TemperatureData,
}


def validate_measurement(kind: str, data: dict[str, Any]) -> dict[str, Any]:
    model = _DATA_MODELS.get(kind)
    if model is None:
        raise DomainError("unknown_step", f"Неизвестный вид измерения: {kind}", 422)
    try:
        return model.model_validate(data).model_dump(exclude_none=True)
    except ValidationError as exc:
        detail = "; ".join(err["msg"] for err in exc.errors())
        raise DomainError("bad_measurement", f"Прибор прислал недопустимые данные: {detail}", 422) from exc


# --------------------------------------------------------------------------
# Служебное
# --------------------------------------------------------------------------


def short_name(full_name: str) -> str:
    """«Иванов Иван Иванович» → «Иванов И. И.»"""
    parts = full_name.split()
    if not parts:
        return ""
    return " ".join([parts[0]] + [p[0] + "." for p in parts[1:3]])


async def audit(
    ctx: Ctx, actor_type: str, actor_id: int | None, action: str, exam_id: str | None = None, **data: Any
) -> None:
    ctx.session.add(AuditEvent(actor_type=actor_type, actor_id=actor_id, action=action, exam_id=exam_id, data=data))


def _bump(ctx: Ctx, exam: Exam) -> None:
    exam.version += 1
    exam.updated_at = utcnow()
    ctx.notify(f"exam:{exam.id}")


def _enqueue(ctx: Ctx, device_id: int, type_: str, exam_id: str | None = None, **payload: Any) -> None:
    ctx.session.add(DeviceCommand(device_id=device_id, exam_id=exam_id, type=type_, payload=payload))
    ctx.notify(f"device:{device_id}")


# О блокировках строк. Везде берётся FOR NO KEY UPDATE (key_share=True), а не FOR UPDATE:
# первичные ключи мы не меняем, а FOR UPDATE конфликтует со вставкой дочерних строк
# (команда терминалу ссылается и на осмотр, и на терминал). С FOR UPDATE запросы
# терминала (терминал → осмотр) и водителя (осмотр → команда терминалу) намертво
# блокировали друг друга в PostgreSQL. Порядок явных блокировок: сначала терминал, потом осмотр.


async def load_exam(ctx: Ctx, exam_id: str) -> Exam:
    """Загрузить осмотр под блокировкой строки: параллельные изменения выстраиваются в очередь."""
    exam = (
        await ctx.session.execute(select(Exam).where(Exam.id == exam_id).with_for_update(key_share=True))
    ).scalar_one_or_none()
    if exam is None:
        raise not_found("Осмотр не найден")
    return exam


async def _load_steps(ctx: Ctx, exam_id: str) -> list[ExamStep]:
    rows = await ctx.session.execute(select(ExamStep).where(ExamStep.exam_id == exam_id).order_by(ExamStep.position))
    return list(rows.scalars())


def _require_owner(exam: Exam, *, employee_id: int | None = None, device_id: int | None = None) -> None:
    # Чужой осмотр неотличим от несуществующего: не подсказываем, что такой id есть.
    if employee_id is not None and exam.employee_id != employee_id:
        raise not_found("Осмотр не найден")
    if device_id is not None and exam.device_id != device_id:
        raise not_found("Осмотр не найден")


def _require_state(exam: Exam, *states: str) -> None:
    if exam.state not in states:
        raise DomainError("wrong_state", _STATE_MESSAGES.get(exam.state, "Осмотр в другом состоянии"))


_STATE_MESSAGES = {
    "in_progress": "Осмотр ещё не завершён",
    "paused": "Осмотр на паузе: идёт перерыв перед повторным измерением давления",
    "finishing": "Осмотр уже передаётся медработнику",
    "awaiting_medic": "Осмотр уже ждёт решения медработника",
    "in_review": "Осмотр уже рассматривает медработник",
    "completed": "Осмотр уже завершён",
    "cancelled": "Осмотр отменён",
    "expired": "Время осмотра истекло. Начните заново — отсканируйте QR-код на терминале",
}


# --------------------------------------------------------------------------
# Терминал: связь и QR
# --------------------------------------------------------------------------


def _ru(value: float, digits: int = 1) -> str:
    return f"{value:.{digits}f}".replace(".", ",")


def conditions_problem(conditions: dict[str, Any] | None, settings: Any) -> dict[str, str] | None:
    """Что не так с условиями работы терминала: корпус, часы, воздух и свет в помещении."""
    found = conditions or {}
    if found.get("case_closed") is False:
        return {"code": "case_open", "message": "Вскрыт корпус терминала"}
    skew = found.get("clock_skew_s")
    if isinstance(skew, (int, float)) and abs(skew) > settings.device_clock_skew_max_s:
        return {"code": "clock_skew", "message": f"Часы терминала расходятся с сервером на {abs(round(skew))} с"}
    ambient = found.get("ambient_c")
    if ambient is not None and not settings.env_temp_min_c <= ambient <= settings.env_temp_max_c:
        return {
            "code": "conditions_out_of_range",
            "message": f"Температура в помещении {_ru(ambient)} °C — допустимо от "
            f"{_ru(settings.env_temp_min_c, 0)} до {_ru(settings.env_temp_max_c, 0)} °C",
        }
    humidity = found.get("humidity_pct")
    if humidity is not None and humidity > settings.env_humidity_max_pct:
        return {
            "code": "conditions_out_of_range",
            "message": f"Влажность в помещении {_ru(humidity, 0)} % — допустимо до "
            f"{_ru(settings.env_humidity_max_pct, 0)} %",
        }
    lux = found.get("lux")
    if lux is not None and lux < settings.env_lux_min:
        return {
            "code": "conditions_out_of_range",
            "message": f"Освещённость {_ru(lux, 0)} лк — нужно не меньше {_ru(settings.env_lux_min, 0)} лк",
        }
    if settings.require_conditions:
        titles = (
            ("ambient_c", "температуре воздуха"),
            ("humidity_pct", "влажности"),
            ("lux", "освещённости"),
            ("case_closed", "состоянии корпуса"),
        )
        unknown = [title for key, title in titles if found.get(key) is None]
        if unknown:
            return {"code": "conditions_unknown", "message": "Нет сведений о " + ", ".join(unknown)}
    return None


def blocked_reason(device: Device, settings: Any, today: date) -> dict[str, str] | None:
    """Почему терминал сейчас не может принимать осмотры (или None, если может)."""
    if not device.is_active:
        return {"code": "device_disabled", "message": "Терминал отключён администратором"}
    allowed = settings.device_sw_allowed
    if allowed and (not device.sw_checksum or allowed.get(device.sw_version) != device.sw_checksum):
        return {"code": "software_mismatch", "message": "Программа терминала не совпадает с выпущенной версией"}
    problem = conditions_problem(device.conditions, settings)
    if problem is not None:
        return problem
    free = (device.health or {}).get("disk_free_mb")
    if isinstance(free, (int, float)) and free < settings.device_min_disk_free_mb:
        # Без места на диске запись видео оборвётся посреди осмотра — лучше не начинать.
        return {"code": "disk_full", "message": f"На терминале кончается место для видео: свободно {int(free)} МБ"}
    if not (settings.dev_mode or settings.allow_simulators):
        if any(item.get("driver") == "sim" for item in device.instruments or []):
            return {"code": "simulator", "message": "На терминале включён эмулятор прибора"}
    for item in device.instruments or []:
        title = _INSTRUMENT_TITLES.get(item.get("kind", ""), item.get("kind", "прибор"))
        if item.get("ok") is False:
            return {"code": "instrument_fault", "message": f"Неисправность: {title}"}
        if settings.require_verification and item.get("kind") in MEASURING_KINDS:
            until = item.get("verified_until")
            if not until:
                return {"code": "verification_unknown", "message": f"Нет сведений о поверке: {title}"}
            if date.fromisoformat(until) < today:
                return {"code": "verification_expired", "message": f"Истёк срок поверки: {title}"}
    if settings.require_verification:
        present = {item.get("kind") for item in device.instruments or []}
        missing = [k for k in MEASURING_KINDS if k not in present]
        if missing:
            title = _INSTRUMENT_TITLES.get(missing[0], missing[0])
            return {"code": "instrument_missing", "message": f"Не подключён прибор: {title}"}
    return None


_INSTRUMENT_TITLES = {
    "alcohol": "алкотестер",
    "blood_pressure": "тонометр",
    "temperature": "термометр",
    "camera": "камера",
    "environment": "датчики помещения",
}


def device_snapshot(device: Device) -> dict[str, Any]:
    """Каким терминал был в момент осмотра — сохраняется в самом осмотре."""
    return {
        "model": device.model,
        "sw_version": device.sw_version,
        "sw_checksum": device.sw_checksum,
        "conditions": dict(device.conditions or {}),
    }


async def heartbeat(
    ctx: Ctx,
    device_id: int,
    *,
    sw_version: str,
    model: str,
    instruments: list[dict[str, Any]],
    current_exam_id: str | None,
    need_pairing: bool,
    sw_checksum: str = "",
    conditions: dict[str, Any] | None = None,
    device_time: datetime | None = None,
    health: dict[str, Any] | None = None,
) -> dict[str, Any]:
    settings = ctx.settings
    now = utcnow()
    device = (
        await ctx.session.execute(select(Device).where(Device.id == device_id).with_for_update(key_share=True))
    ).scalar_one()
    device.last_seen_at = now
    device.sw_version = sw_version
    device.sw_checksum = sw_checksum
    device.model = model
    device.instruments = instruments
    state = {key: value for key, value in (conditions or {}).items() if value is not None}
    if device_time is not None:
        # В расхождение попадает и время запроса в пути — для порога в минуты это неважно.
        state["clock_skew_s"] = round((device_time - now).total_seconds(), 1)
    state["at"] = now.isoformat()
    device.conditions = state
    if health is not None:
        device.health = {**{key: value for key, value in health.items() if value is not None}, "at": now.isoformat()}

    active = (
        (
            await ctx.session.execute(
                select(Exam)
                .where(Exam.device_id == device.id, Exam.state == "in_progress")
                .with_for_update(key_share=True)
            )
        )
        .scalars()
        .first()
    )
    # Терминал уже начинал этот осмотр, а теперь о нём не знает — значит, перезагрузился.
    if (
        active is not None
        and active.device_started_at is not None
        and current_exam_id != active.id
        and (now - active.device_started_at).total_seconds() >= settings.device_lost_exam_grace_s
    ):
        await cancel_exam(ctx, active, "device_restarted", actor=("system", None))
        active = None

    blocked = blocked_reason(device, settings, now.date())
    pairing: dict[str, Any] | None = None
    if active is None and blocked is None:
        ttl = settings.pairing_ttl_s
        remaining = (device.pair_expires_at - now).total_seconds() if device.pair_expires_at else 0.0
        if need_pairing or device.pair_hash is None or remaining < ttl / 2:
            token = secrets.token_urlsafe(16)
            # Предыдущий код доживает свой срок: человек мог сканировать его секунду назад.
            device.pair_prev_hash, device.pair_prev_expires_at = device.pair_hash, device.pair_expires_at
            device.pair_hash = hash_token(token)
            device.pair_expires_at = now + timedelta(seconds=ttl)
            pairing = {
                "token": token,
                "url": f"{settings.public_base_url.rstrip('/')}/m/?t={token}",
                "expires_in": ttl,
            }
        else:
            pairing = {"keep": True, "expires_in": int(remaining)}
    else:
        _clear_pairing(device)

    return {
        "server_time": now.isoformat(),
        "busy": active is not None,
        "blocked": blocked,
        "pairing": pairing,
    }


def _clear_pairing(device: Device) -> None:
    device.pair_hash = None
    device.pair_expires_at = None
    device.pair_prev_hash = None
    device.pair_prev_expires_at = None


def _pairing_match(token: str, now: datetime) -> Any:
    token_hash = hash_token(token)
    return or_(
        (Device.pair_hash == token_hash) & (Device.pair_expires_at > now),
        (Device.pair_prev_hash == token_hash) & (Device.pair_prev_expires_at > now),
    )


def _pairing_expired() -> DomainError:
    return DomainError("pairing_expired", "QR-код устарел. Отсканируйте новый код на экране терминала", 410)


async def peek_pairing(ctx: Ctx, token: str) -> tuple[Device, Organization]:
    """Проверить код из QR, не расходуя его."""
    row = (
        await ctx.session.execute(
            select(Device, Organization)
            .join(Organization, Organization.id == Device.org_id)
            .where(_pairing_match(token, utcnow()))
        )
    ).first()
    if row is None:
        raise _pairing_expired()
    return row[0], row[1]


# --------------------------------------------------------------------------
# Водитель
# --------------------------------------------------------------------------


async def create_exam(ctx: Ctx, employee_id: int, token: str, kind: str) -> Exam:
    settings = ctx.settings
    now = utcnow()
    if kind not in EXAM_KINDS:
        raise DomainError("bad_kind", "Неизвестный вид осмотра", 422)

    device = (
        await ctx.session.execute(select(Device).where(_pairing_match(token, now)).with_for_update(key_share=True))
    ).scalar_one_or_none()
    if device is None:
        raise _pairing_expired()

    employee = (await ctx.session.execute(select(Employee).where(Employee.id == employee_id))).scalar_one()
    if not employee.is_active:
        raise DomainError("employee_inactive", "Ваша учётная запись отключена. Обратитесь к работодателю", 403)
    if employee.org_id != device.org_id:
        raise DomainError("wrong_org", "Этот терминал принадлежит другой организации", 403)
    if employee.consent_at is None:
        raise DomainError("consent_required", "Нужно согласие на обработку данных и проведение осмотра", 403)

    blocked = blocked_reason(device, settings, now.date())
    if blocked is not None:
        raise DomainError(blocked["code"], f"Терминал не готов. {blocked['message']}")
    offline_after = timedelta(seconds=settings.device_offline_after_s)
    if device.last_seen_at is None or now - device.last_seen_at > offline_after:
        raise DomainError("device_offline", "Терминал не на связи. Попробуйте через минуту")

    busy = await ctx.session.scalar(
        select(func.count()).select_from(Exam).where(Exam.device_id == device.id, Exam.state == "in_progress")
    )
    if busy:
        raise DomainError("device_busy", "Терминал занят: на нём идёт другой осмотр")

    open_exams = (
        (
            await ctx.session.execute(
                select(Exam)
                .where(
                    Exam.employee_id == employee.id,
                    Exam.state.in_(("in_progress", "paused", "finishing", "awaiting_medic", "in_review")),
                )
                .with_for_update(key_share=True)
            )
        )
        .scalars()
        .all()
    )
    for other in open_exams:
        if other.state in ("in_progress", "paused"):
            # Человек начал заново — прошлый незавершённый осмотр (в том числе на паузе) закрываем.
            await cancel_exam(ctx, other, "superseded", actor=("employee", employee.id))
        else:
            raise DomainError("exam_pending", "Ваш предыдущий осмотр ещё на рассмотрении у медработника")

    _clear_pairing(device)  # код из QR одноразовый

    exam = Exam(
        kind=kind,
        org_id=device.org_id,
        device_id=device.id,
        employee_id=employee.id,
        state="in_progress",
        device_state=device_snapshot(device),
    )
    ctx.session.add(exam)
    await ctx.session.flush()
    for position, step_kind in enumerate(settings.step_order):
        ctx.session.add(ExamStep(exam_id=exam.id, kind=step_kind, position=position))
    _enqueue(
        ctx,
        device.id,
        "start_exam",
        exam.id,
        kind=kind,
        employee_name=short_name(employee.full_name),
        steps=list(settings.step_order),
    )
    await audit(ctx, "employee", employee.id, "exam_created", exam.id, device=device.serial, kind=kind)
    ctx.notify(f"exam:{exam.id}")
    return exam


async def set_complaints(ctx: Ctx, employee_id: int, exam_id: str, has_complaints: bool, text: str) -> Exam:
    exam = await load_exam(ctx, exam_id)
    _require_owner(exam, employee_id=employee_id)
    _require_state(exam, "in_progress")
    exam.complaints = {"has_complaints": has_complaints, "text": text.strip()[:2000] if has_complaints else ""}
    _bump(ctx, exam)
    await _maybe_finish(ctx, exam)
    return exam


async def start_step(ctx: Ctx, employee_id: int, exam_id: str, kind: str) -> Exam:
    exam = await load_exam(ctx, exam_id)
    _require_owner(exam, employee_id=employee_id)
    _require_state(exam, "in_progress")
    if exam.device_started_at is None:
        raise DomainError("device_not_ready", "Терминал ещё готовится. Подождите несколько секунд")
    steps = await _load_steps(ctx, exam.id)
    step = next((s for s in steps if s.kind == kind), None)
    if step is None:
        raise DomainError("unknown_step", "Такого измерения в осмотре нет", 404)
    if any(s.status == "running" for s in steps):
        raise DomainError("step_running", "Дождитесь окончания текущего измерения")
    if step.status == "done":
        raise DomainError("step_done", "Это измерение уже выполнено")
    if step.status == "repeat":
        now = utcnow()
        if step.repeat_until is not None and now > step.repeat_until:
            raise DomainError("repeat_expired", "Время повторного измерения вышло — учтён первый результат")
        if step.repeat_from is not None and now < step.repeat_from:
            left = math.ceil((step.repeat_from - now).total_seconds())
            raise DomainError(
                "repeat_too_early",
                f"Повторное измерение можно сделать через {left // 60}:{left % 60:02d}. Посидите спокойно",
            )
        step.repeats += 1
        step.repeat_from = step.repeat_until = None
    if step.failures >= ctx.settings.step_max_attempts:
        raise DomainError("attempts_exhausted", "Попытки измерения исчерпаны")
    step.status = "running"
    step.attempts += 1
    step.error = None
    step.progress = None
    step.started_at = utcnow()
    step.finished_at = None
    _enqueue(ctx, exam.device_id, "run_step", exam.id, kind=kind, attempt=step.attempts)
    _bump(ctx, exam)
    return exam


async def cancel_by_employee(ctx: Ctx, employee_id: int, exam_id: str) -> Exam:
    exam = await load_exam(ctx, exam_id)
    _require_owner(exam, employee_id=employee_id)
    _require_state(exam, "in_progress")
    await cancel_exam(ctx, exam, "by_employee", actor=("employee", employee_id))
    return exam


async def cancel_exam(ctx: Ctx, exam: Exam, reason: str, *, actor: tuple[str, int | None]) -> None:
    """Отменить осмотр. state «expired» — только для брошенных по таймауту."""
    exam.state = "expired" if reason == "idle_timeout" else "cancelled"
    exam.cancel_reason = reason
    for step in await _load_steps(ctx, exam.id):
        if step.status == "running":
            step.status = "failed"
            step.error = "Осмотр отменён"
            step.finished_at = utcnow()
    _enqueue(ctx, exam.device_id, "cancel_exam", exam.id, reason=reason)
    await audit(ctx, actor[0], actor[1], "exam_cancelled", exam.id, reason=reason)
    _bump(ctx, exam)


# --------------------------------------------------------------------------
# Терминал: ход осмотра
# --------------------------------------------------------------------------


async def device_started(ctx: Ctx, device_id: int, exam_id: str) -> None:
    exam = await load_exam(ctx, exam_id)
    _require_owner(exam, device_id=device_id)
    _require_state(exam, "in_progress")
    if exam.device_started_at is None:
        exam.device_started_at = utcnow()
        _bump(ctx, exam)


async def _running_step(
    ctx: Ctx, device_id: int, exam_id: str, kind: str, attempt: int | None = None
) -> tuple[Exam, ExamStep] | None:
    """Осмотр и его шаг, который сейчас выполняется.

    attempt — номер попытки, к которой относится сообщение терминала (он получил его с командой
    run_step). None вместо пары означает: это повтор уже принятого сообщения — терминал не
    дождался ответа из-за обрыва связи и отправил его снова; делать с ним ничего не нужно.
    """
    exam = await load_exam(ctx, exam_id)
    _require_owner(exam, device_id=device_id)
    step = next((s for s in await _load_steps(ctx, exam.id) if s.kind == kind), None)
    if attempt is not None and step is not None and attempt == step.attempts and step.status != "running":
        return None
    _require_state(exam, "in_progress")
    if step is None or step.status != "running":
        raise DomainError("step_not_running", "Это измерение сейчас не выполняется")
    if attempt is not None and attempt != step.attempts:
        # Запоздавшее сообщение о прошлой попытке не должно закрыть текущую.
        raise DomainError("stale_attempt", "Сообщение относится к прошлой попытке измерения")
    return exam, step


async def step_progress(
    ctx: Ctx, device_id: int, exam_id: str, kind: str, stage: str, message: str, percent: int | None
) -> None:
    found = await _running_step(ctx, device_id, exam_id, kind)
    assert found is not None  # без номера попытки повтор не распознаётся
    exam, step = found
    step.progress = {"stage": stage, "message": message, "percent": percent}
    _bump(ctx, exam)


async def step_failed(
    ctx: Ctx, device_id: int, exam_id: str, kind: str, code: str, message: str, attempt: int | None = None
) -> None:
    found = await _running_step(ctx, device_id, exam_id, kind, attempt)
    if found is None:
        return
    exam, step = found
    step.status = "failed"
    step.failures += 1
    step.error = message[:300] or "Измерение не удалось"
    step.progress = None
    step.finished_at = utcnow()
    await audit(ctx, "device", device_id, "step_failed", exam.id, kind=kind, code=code, attempt=step.attempts)
    if step.failures >= ctx.settings.step_max_attempts:
        await cancel_exam(ctx, exam, "measurement_failed", actor=("system", None))
    else:
        _bump(ctx, exam)


async def add_measurement(
    ctx: Ctx,
    device_id: int,
    exam_id: str,
    kind: str,
    data: dict[str, Any],
    instrument: dict[str, Any],
    taken_at: datetime | None,
    attempt: int | None = None,
) -> None:
    """Записать результат измерения. Повторная отправка того же результата ничего не меняет.

    Терминал повторяет отправку, пока не получит ответ: связь могла оборваться уже после того,
    как сервер всё записал. Номер попытки позволяет отличить такой повтор от нового измерения;
    вторую запись той же попытки не пропустит и сама база (уникальный ключ).
    """
    clean = validate_measurement(kind, data)
    found = await _running_step(ctx, device_id, exam_id, kind, attempt)
    if found is None:
        return
    exam, step = found
    now = utcnow()
    ctx.session.add(
        Measurement(
            exam_id=exam.id,
            kind=kind,
            attempt=step.attempts,
            data=clean,
            instrument=instrument,
            taken_at=taken_at or now,
        )
    )
    step.status = "done"
    step.progress = None
    step.finished_at = now
    exam.results = {**(exam.results or {}), kind: clean}
    if kind == "blood_pressure" and step.repeats < ctx.settings.bp_repeat_max:
        individual = await ctx.session.scalar(select(Employee.norms).where(Employee.id == exam.employee_id))
        if rules.bp_deviates(clean, rules.norms_for(individual, ctx.settings)):
            # Вне нормы: по Порядку — повторное измерение после отдыха, а не сразу к медработнику.
            step.status = "repeat"
            step.repeat_from = now + timedelta(seconds=ctx.settings.bp_repeat_min_s)
            step.repeat_until = now + timedelta(seconds=ctx.settings.bp_repeat_max_s)
    await audit(ctx, "device", device_id, "measurement", exam.id, kind=kind, attempt=step.attempts)
    _bump(ctx, exam)
    await ctx.session.flush()
    await _maybe_finish(ctx, exam)


async def skip_repeat(ctx: Ctx, employee_id: int, exam_id: str, kind: str) -> Exam:
    """Водитель отказался от повторного измерения — это та же «неявка на повторное исследование»."""
    exam = await load_exam(ctx, exam_id)
    _require_owner(exam, employee_id=employee_id)
    _require_state(exam, "in_progress", "paused")
    step = next((s for s in await _load_steps(ctx, exam.id) if s.kind == kind), None)
    if step is None or step.status != "repeat":
        raise DomainError("no_repeat", "Повторное измерение не назначено")
    await _repeat_missed(ctx, exam, step, actor=("employee", employee_id))
    return exam


async def _repeat_missed(ctx: Ctx, exam: Exam, step: ExamStep, *, actor: tuple[str, int | None]) -> None:
    """Повторного измерения не было: «учитываются первично полученные результаты» (пункт 12 Порядка)."""
    first = (
        (
            await ctx.session.execute(
                select(Measurement)
                .where(Measurement.exam_id == exam.id, Measurement.kind == step.kind)
                .order_by(Measurement.id)
                .limit(1)
            )
        )
        .scalars()
        .first()
    )
    if first is not None:
        exam.results = {**(exam.results or {}), step.kind: first.data}
    step.status = "done"
    step.repeat_from = step.repeat_until = None
    step.repeat_missed = True
    await audit(ctx, actor[0], actor[1], "repeat_missed", exam.id, kind=step.kind, repeats=step.repeats)
    _bump(ctx, exam)
    await ctx.session.flush()
    await _maybe_finish(ctx, exam)


async def _evaluate_flags(ctx: Ctx, exam: Exam, steps: list[ExamStep]) -> list[dict[str, Any]]:
    """Свести результаты измерений, жалобы и нормы в список замечаний для медработника."""
    employee = (await ctx.session.execute(select(Employee).where(Employee.id == exam.employee_id))).scalar_one()
    norms = rules.norms_for(employee.norms, ctx.settings)
    pressure = next((s for s in steps if s.kind == "blood_pressure"), None)
    bp_history: list[dict[str, Any]] = []
    if pressure is not None and (pressure.repeats or pressure.repeat_missed):
        bp_history = list(
            (
                await ctx.session.execute(
                    select(Measurement.data)
                    .where(Measurement.exam_id == exam.id, Measurement.kind == "blood_pressure")
                    .order_by(Measurement.id)
                )
            ).scalars()
        )
    return rules.evaluate(
        exam.results,
        exam.complaints,
        {s.kind: s.failures for s in steps},
        norms,
        bp_history=bp_history,
        bp_repeat_missed=bool(pressure is not None and pressure.repeat_missed),
    )


def _only_bp_repeat_pending(pending: list[ExamStep], now: datetime) -> bool:
    """Остался единственный невыполненный шаг — ожидание повторного измерения давления,
    и окно повтора ещё не открылось. Только в этом случае терминал можно отпустить."""
    return (
        len(pending) == 1
        and pending[0].kind == "blood_pressure"
        and pending[0].status == "repeat"
        and pending[0].repeat_from is not None
        and pending[0].repeat_from > now
    )


async def _video_present(ctx: Ctx, exam_id: str) -> bool:
    count = await ctx.session.scalar(
        select(func.count())
        .select_from(Media)
        .where(
            Media.exam_id == exam_id,
            Media.kind == "video",
            Media.uploaded_at.is_not(None),
            Media.deleted_at.is_(None),
        )
    )
    return bool(count)


async def _pause(ctx: Ctx, exam: Exam) -> None:
    """Отпустить терминал на время перерыва перед повторным измерением давления.

    Запись первого отрезка уже идёт на терминале; команда pause_exam велит ему
    завершить и дослать этот отрезок и показать QR. Вернуться к повтору человек
    сможет, снова отсканировав код того же терминала (resume)."""
    exam.state = "paused"
    exam.device_started_at = None  # терминал больше не ведёт этот осмотр
    _enqueue(ctx, exam.device_id, "pause_exam", exam.id)
    await audit(ctx, "system", None, "exam_paused", exam.id)
    _bump(ctx, exam)


async def _maybe_finish(ctx: Ctx, exam: Exam) -> None:
    """Все измерения сделаны и жалобы указаны — передаём осмотр дальше.
    Либо остался только перерыв перед повтором давления — отпускаем терминал."""
    if exam.complaints is None or exam.state not in ("in_progress", "paused"):
        return
    steps = await _load_steps(ctx, exam.id)
    if not steps:
        return
    pending = [s for s in steps if s.status != "done"]
    if pending:
        if (
            exam.state == "in_progress"
            and ctx.settings.release_terminal_for_bp_repeat
            and _only_bp_repeat_pending(pending, utcnow())
        ):
            await _pause(ctx, exam)
        return

    exam.flags = await _evaluate_flags(ctx, exam, steps)
    exam.submitted_at = utcnow()
    if exam.state == "paused":
        # Терминал давно отпущен; запись сделана до перерыва — сразу к медработнику.
        await audit(ctx, "system", None, "exam_submitted", exam.id, from_paused=True)
        _to_queue(ctx, exam, video_missing=not await _video_present(ctx, exam.id))
        return
    exam.state = "finishing"
    _enqueue(ctx, exam.device_id, "finish_exam", exam.id)
    await audit(ctx, "system", None, "exam_submitted", exam.id)
    _bump(ctx, exam)


async def resume(ctx: Ctx, employee_id: int, exam_id: str, token: str) -> Exam:
    """Вернуться к повторному измерению давления: снова занять тот же свободный терминал."""
    settings = ctx.settings
    now = utcnow()
    exam = await load_exam(ctx, exam_id)
    _require_owner(exam, employee_id=employee_id)
    _require_state(exam, "paused")

    waiting = next(
        (s for s in await _load_steps(ctx, exam.id) if s.kind == "blood_pressure" and s.status == "repeat"),
        None,
    )
    # Окно повтора уже закрылось, а человек только сейчас вернулся: учитываем первый результат
    # и отдаём осмотр медработнику — повторять поздно (пункт 12 Порядка).
    if waiting is not None and waiting.repeat_until is not None and now > waiting.repeat_until:
        await _repeat_missed(ctx, exam, waiting, actor=("employee", employee_id))
        return exam
    if waiting is not None and waiting.repeat_from is not None and now < waiting.repeat_from:
        raise DomainError("repeat_too_early", "Ещё рано: дождитесь, когда можно измерить повторно")

    device = (
        await ctx.session.execute(select(Device).where(_pairing_match(token, now)).with_for_update(key_share=True))
    ).scalar_one_or_none()
    if device is None:
        raise _pairing_expired()
    if device.id != exam.device_id:
        raise DomainError("wrong_terminal", "Вернитесь к тому терминалу, на котором начали осмотр")

    blocked = blocked_reason(device, settings, now.date())
    if blocked is not None:
        raise DomainError(blocked["code"], f"Терминал не готов. {blocked['message']}")
    offline_after = timedelta(seconds=settings.device_offline_after_s)
    if device.last_seen_at is None or now - device.last_seen_at > offline_after:
        raise DomainError("device_offline", "Терминал не на связи. Попробуйте через минуту")
    busy = await ctx.session.scalar(
        select(func.count()).select_from(Exam).where(Exam.device_id == device.id, Exam.state == "in_progress")
    )
    if busy:
        raise DomainError("device_busy", "Терминал занят другим осмотром. Подождите и попробуйте снова")

    _clear_pairing(device)  # код из QR одноразовый
    employee = (await ctx.session.execute(select(Employee).where(Employee.id == exam.employee_id))).scalar_one()
    exam.state = "in_progress"
    exam.device_state = device_snapshot(device)
    _enqueue(
        ctx,
        device.id,
        "start_exam",
        exam.id,
        kind=exam.kind,
        employee_name=short_name(employee.full_name),
        steps=list(settings.step_order),
    )
    await audit(ctx, "employee", employee_id, "exam_resumed", exam.id, device=device.serial)
    _bump(ctx, exam)
    return exam


def _to_queue(ctx: Ctx, exam: Exam, *, video_missing: bool) -> None:
    exam.state = "awaiting_medic"
    if video_missing and not any(f.get("code") == "video_missing" for f in exam.flags or []):
        exam.flags = [
            *(exam.flags or []),
            {"code": "video_missing", "severity": "critical", "message": "Видеозапись осмотра не получена"},
        ]
    _bump(ctx, exam)
    ctx.notify("queue")


async def device_finished(ctx: Ctx, device_id: int, exam_id: str, video_ok: bool) -> None:
    """Терминал закончил запись. Если видео снять не удалось — не ждём его зря."""
    exam = await load_exam(ctx, exam_id)
    _require_owner(exam, device_id=device_id)
    if exam.state == "finishing" and not video_ok:
        _to_queue(ctx, exam, video_missing=True)
        await audit(ctx, "device", device_id, "video_failed", exam.id)


# --------------------------------------------------------------------------
# Медиа
# --------------------------------------------------------------------------

_MEDIA_TYPES = {
    ("video", "video/mp4"): "mp4",
    ("photo", "image/jpeg"): "jpg",
}


async def media_init(ctx: Ctx, device_id: int, exam_id: str, kind: str, content_type: str) -> Media:
    ext = _MEDIA_TYPES.get((kind, content_type))
    if ext is None:
        raise DomainError("bad_media", "Неподдерживаемый тип файла", 422)
    exam = await load_exam(ctx, exam_id)
    _require_owner(exam, device_id=device_id)
    if exam.state in ("cancelled", "expired"):
        # Запись отменённого осмотра хранить незачем — терминал её удалит.
        raise DomainError("exam_closed", "Осмотр отменён, файл не нужен", 410)
    now = utcnow()
    media = Media(
        exam_id=exam.id,
        kind=kind,
        content_type=content_type,
        storage_key="",
        expires_at=now + timedelta(days=ctx.settings.video_retention_days),
    )
    ctx.session.add(media)
    await ctx.session.flush()
    media.storage_key = f"exams/{now:%Y/%m/%d}/{exam.id}/{media.id}.{ext}"
    return media


async def media_uploaded(ctx: Ctx, device_id: int, media_id: str, size: int, sha256: str) -> None:
    """Файл лёг в хранилище: запоминаем размер и хеш."""
    media = await _device_media(ctx, device_id, media_id)
    media.size = size
    media.sha256 = sha256


async def media_complete(ctx: Ctx, device_id: int, media_id: str, sha256: str) -> None:
    """Терминал подтверждает, что файл дошёл целиком; сверяем хеш с тем, что получили."""
    media = await _device_media(ctx, device_id, media_id)
    if media.uploaded_at is not None:
        return
    if media.sha256 is None:
        raise DomainError("not_uploaded", "Файл ещё не загружен")
    if media.sha256 != sha256.lower():
        raise DomainError("hash_mismatch", "Файл повреждён при передаче", 422)
    media.uploaded_at = utcnow()
    exam = await load_exam(ctx, media.exam_id)
    await audit(ctx, "device", device_id, "media_uploaded", exam.id, media=media.id, kind=media.kind)
    if media.kind == "video" and exam.state == "finishing":
        _to_queue(ctx, exam, video_missing=False)
    else:
        if media.kind == "video" and exam.state in ("awaiting_medic", "in_review"):
            # Видео догнало осмотр, уже отданный медику без него.
            exam.flags = [f for f in exam.flags or [] if f.get("code") != "video_missing"]
        _bump(ctx, exam)


async def _device_media(ctx: Ctx, device_id: int, media_id: str) -> Media:
    row = (
        await ctx.session.execute(
            select(Media, Exam.device_id)
            .join(Exam, Exam.id == Media.exam_id)
            .where(Media.id == media_id)
            .with_for_update(of=Media, key_share=True)
        )
    ).first()
    if row is None or row[1] != device_id:
        raise not_found("Файл не найден")
    return row[0]


# --------------------------------------------------------------------------
# Медработник
# --------------------------------------------------------------------------


async def claim_next(ctx: Ctx, medic_id: int) -> Exam | None:
    """Взять следующий осмотр из очереди. У медработника в работе всегда не больше одного."""
    mine = (
        (
            await ctx.session.execute(
                select(Exam).where(Exam.state == "in_review", Exam.medic_id == medic_id).order_by(Exam.claimed_at)
            )
        )
        .scalars()
        .first()
    )
    if mine is not None:
        return mine
    exam = (
        (
            await ctx.session.execute(
                select(Exam)
                .where(Exam.state == "awaiting_medic")
                .order_by(Exam.submitted_at)
                .limit(1)
                # Два медработника не получат один и тот же осмотр и не будут ждать друг друга.
                .with_for_update(skip_locked=True, key_share=True)
            )
        )
        .scalars()
        .first()
    )
    if exam is None:
        return None
    exam.state = "in_review"
    exam.medic_id = medic_id
    exam.claimed_at = utcnow()
    await audit(ctx, "staff", medic_id, "exam_claimed", exam.id)
    _bump(ctx, exam)
    ctx.notify("queue")
    return exam


async def _my_review(ctx: Ctx, medic_id: int, exam_id: str) -> Exam:
    exam = await load_exam(ctx, exam_id)
    if exam.state != "in_review" or exam.medic_id != medic_id:
        raise DomainError("not_yours", "Этот осмотр сейчас не у вас в работе")
    return exam


def _release(ctx: Ctx, exam: Exam) -> None:
    exam.state = "awaiting_medic"
    exam.medic_id = None
    exam.claimed_at = None
    exam.signed_payload = None
    exam.signed_hash = None
    _bump(ctx, exam)
    ctx.notify("queue")


async def release(ctx: Ctx, medic_id: int, exam_id: str) -> None:
    exam = await _my_review(ctx, medic_id, exam_id)
    _release(ctx, exam)
    await audit(ctx, "staff", medic_id, "exam_released", exam.id)


async def prepare_decision(
    ctx: Ctx, medic_id: int, exam_id: str, decision: str, reasons: list[str], comment: str
) -> dict[str, str]:
    """Сформировать текст заключения, который медработник подпишет."""
    if decision not in conclusion.DECISIONS:
        raise DomainError("bad_decision", "Неизвестное решение", 422)
    unknown = [r for r in reasons if r not in conclusion.REASONS]
    if unknown:
        raise DomainError("bad_reason", f"Неизвестная причина: {unknown[0]}", 422)
    if decision == "not_admitted" and not reasons:
        raise DomainError("reason_required", "Укажите причину недопуска", 422)
    if decision == "admitted":
        reasons = []

    exam = await _my_review(ctx, medic_id, exam_id)
    session = ctx.session
    media = (
        (
            await session.execute(
                select(Media).where(Media.exam_id == exam.id, Media.uploaded_at.is_not(None)).order_by(Media.created_at)
            )
        )
        .scalars()
        .all()
    )
    if decision == "admitted" and ctx.settings.require_video and not any(m.kind == "video" for m in media):
        raise DomainError("video_required", "Без видеозаписи осмотра допуск оформить нельзя")

    employee = (await session.execute(select(Employee).where(Employee.id == exam.employee_id))).scalar_one()
    org = (await session.execute(select(Organization).where(Organization.id == exam.org_id))).scalar_one()
    device = (await session.execute(select(Device).where(Device.id == exam.device_id))).scalar_one()
    medic = (await session.execute(select(StaffUser).where(StaffUser.id == medic_id))).scalar_one()
    measurements = (
        (await session.execute(select(Measurement).where(Measurement.exam_id == exam.id).order_by(Measurement.id)))
        .scalars()
        .all()
    )

    decided_at = utcnow()
    payload = {
        "doc": conclusion.DOC_TYPE,
        "conclusion_no": f"{decided_at:%Y%m%d}-{exam.id[:8].upper()}",
        "exam": {
            "id": exam.id,
            "kind": exam.kind,
            "started_at": exam.created_at.isoformat(),
            "submitted_at": exam.submitted_at.isoformat() if exam.submitted_at else None,
        },
        "organization": {"id": org.id, "name": org.name, "inn": org.inn},
        "employee": {
            "id": employee.id,
            "full_name": employee.full_name,
            "birth_date": employee.birth_date.isoformat() if employee.birth_date else None,
            "sex": employee.sex,
            "personnel_no": employee.personnel_no,
            "snils": employee.snils,
            "license_no": employee.license_no,
        },
        # Терминал — каким он был во время осмотра: программа и условия в помещении.
        "device": {"serial": device.serial, "location": device.location, **(exam.device_state or {})},
        "complaints": exam.complaints,
        "measurements": [
            {
                "kind": m.kind,
                "attempt": m.attempt,
                "data": m.data,
                "instrument": m.instrument,
                "taken_at": m.taken_at.isoformat(),
            }
            for m in measurements
        ],
        "media": [{"id": m.id, "kind": m.kind, "sha256": m.sha256, "size": m.size} for m in media],
        "flags": [f.get("code") for f in exam.flags or []],
        "decision": {"result": decision, "reasons": reasons, "comment": comment.strip()[:2000]},
        # Запись в журнал — в той формулировке, которую предписывает Порядок.
        "record": conclusion.journal_record(exam.kind, decision, reasons, comment.strip()[:2000]),
        "basis": conclusion.ORDER,
        "medic": {
            "id": medic.id,
            "full_name": medic.full_name,
            "snils": medic.snils,
            "cert_thumbprint": medic.cert_thumbprint,
        },
        "decided_at": decided_at.isoformat(),
    }
    text = conclusion.canonical(payload)
    exam.signed_payload = text
    exam.signed_hash = conclusion.sha256_hex(text)
    return {"payload": text, "sha256": exam.signed_hash}


async def commit_decision(ctx: Ctx, medic_id: int, exam_id: str, payload_sha256: str, signature: str | None) -> Exam:
    """Принять подпись и закрыть осмотр. Подпись, которую сервер не проверил, не записывается."""
    exam = await _my_review(ctx, medic_id, exam_id)
    if exam.signed_payload is None or exam.signed_hash is None:
        raise DomainError("not_prepared", "Сначала сформируйте заключение")
    if payload_sha256 != exam.signed_hash:
        # Между «сформировать» и «подписать» данные осмотра не должны меняться.
        raise DomainError("stale_payload", "Заключение изменилось, сформируйте его заново")

    if signature:
        if ctx.verifier is None:
            raise DomainError("signature_unavailable", "На сервере не настроена проверка электронной подписи", 503)
        signer = await asyncio.to_thread(ctx.verifier.verify, exam.signed_payload.encode("utf-8"), signature)
        expected = await ctx.session.scalar(select(StaffUser.cert_thumbprint).where(StaffUser.id == medic_id))
        if not normalize_thumbprint(expected) or signer.thumbprint != normalize_thumbprint(expected):
            raise DomainError(
                "wrong_certificate",
                "Подпись сделана не тем сертификатом, который закреплён за вашей учётной записью",
                422,
            )
        fmt = ctx.verifier.format
        exam.signer = signer.as_dict()
    elif ctx.settings.dev_mode:
        signature = conclusion.dev_sign(ctx.settings.secret_key, exam.signed_payload)
        fmt = "dev-hmac"
    else:
        raise DomainError("signature_required", "Заключение нужно подписать электронной подписью", 422)

    payload = json.loads(exam.signed_payload)
    exam.signature = signature
    exam.signature_format = fmt
    exam.decision = payload["decision"]["result"]
    exam.decision_reasons = payload["decision"]["reasons"]
    exam.decision_comment = payload["decision"]["comment"]
    exam.conclusion_no = payload["conclusion_no"]
    exam.decided_at = datetime.fromisoformat(payload["decided_at"])
    exam.state = "completed"
    _enqueue(ctx, exam.device_id, "show_result", exam.id, result=exam.decision)
    await audit(ctx, "staff", medic_id, "exam_decided", exam.id, decision=exam.decision, signature_format=fmt)
    _bump(ctx, exam)
    ctx.notify("queue")
    return exam


async def acknowledge(ctx: Ctx, employee_id: int, exam_id: str) -> Exam:
    """Простая электронная подпись работника об ознакомлении с заключением (266н, п. 22).

    Работник уже вошёл по одноразовому коду из SMS — это и есть его простая электронная
    подпись. Здесь он осознанным действием на своём телефоне подтверждает, что ознакомлен
    с вынесенным заключением. Подтверждение привязывается к хешу того же текста, который
    подписал медработник, — так видно, с чем именно согласился работник.
    """
    exam = await load_exam(ctx, exam_id)
    _require_owner(exam, employee_id=employee_id)
    _require_state(exam, "completed")
    if exam.examinee_ack_at is not None:
        return exam  # идемпотентно: повторное нажатие ничего не меняет
    exam.examinee_ack_at = utcnow()
    exam.examinee_ack_hash = exam.signed_hash
    await audit(ctx, "employee", employee_id, "examinee_acknowledged", exam.id, conclusion_no=exam.conclusion_no)
    _bump(ctx, exam)
    return exam


# Пометки, не зависящие от норм: при пересчёте под новые нормы их сохраняем.
_NORM_INDEPENDENT_FLAGS = {"video_missing"}


async def _reevaluate_flags(ctx: Ctx, exam: Exam) -> None:
    """Пересчитать пометки осмотра под текущие нормы (например, после изменения индивидуальных
    границ) и разбудить открытые у медработника экраны — без перезагрузки страницы."""
    steps = await _load_steps(ctx, exam.id)
    fresh = await _evaluate_flags(ctx, exam, steps)
    kept = [flag for flag in (exam.flags or []) if flag.get("code") in _NORM_INDEPENDENT_FLAGS]
    exam.flags = fresh + kept
    _bump(ctx, exam)


async def set_individual_norms(
    ctx: Ctx, employee_id: int, norms: dict[str, int], *, actor: tuple[str, int | None]
) -> None:
    """Задать или сбросить индивидуальные границы давления и пульса для человека.

    Сразу пересчитываем его осмотры, которые ждут медработника или уже у него в работе, чтобы
    подсветка отклонений и список замечаний обновились у медработника в реальном времени.
    Пустой словарь сбрасывает индивидуальные нормы к общим.
    """
    employee = (
        await ctx.session.execute(select(Employee).where(Employee.id == employee_id).with_for_update(key_share=True))
    ).scalar_one_or_none()
    if employee is None:
        raise not_found("Сотрудник не найден")
    for low, high in (("sys_min", "sys_max"), ("dia_min", "dia_max"), ("pulse_min", "pulse_max")):
        if low in norms and high in norms and norms[low] >= norms[high]:
            raise DomainError("bad_norms", "Нижняя граница должна быть меньше верхней", 422)
    employee.norms = norms or None
    await audit(ctx, actor[0], actor[1], "norms_changed", employee=employee.id, norms=norms)
    active = (
        (
            await ctx.session.execute(
                select(Exam)
                .where(Exam.employee_id == employee.id, Exam.state.in_(("awaiting_medic", "in_review")))
                .with_for_update(key_share=True)
            )
        )
        .scalars()
        .all()
    )
    for exam in active:
        await _reevaluate_flags(ctx, exam)


# --------------------------------------------------------------------------
# Удалённое обслуживание терминала
# --------------------------------------------------------------------------

# Всё, что сервер может попросить у терминала помимо осмотра. Список закрытый: произвольных
# команд нет, параметров у действий нет — что именно делает каждое, решает сам терминал.
MAINTENANCE_ACTIONS: dict[str, str] = {
    "diagnostics": "Отчёт о состоянии",
    "restart_agent": "Перезапуск программы",
    "restart_screen": "Перезапуск экрана",
    "reboot": "Перезагрузка терминала",
    "remote_on": "Открыть удалённый доступ",
    "remote_off": "Закрыть удалённый доступ",
}
# Эти действия обрывают осмотр, если он идёт.
_DISRUPTIVE_ACTIONS = ("restart_agent", "reboot")


async def request_maintenance(
    ctx: Ctx, staff_id: int, device_id: int, action: str, *, force: bool = False
) -> DeviceTask:
    """Администратор просит терминал что-то сделать с собой. Команда уходит тем же путём, что и осмотр."""
    if action not in MAINTENANCE_ACTIONS:
        raise DomainError("bad_action", "Неизвестное действие", 422)
    device = (
        await ctx.session.execute(select(Device).where(Device.id == device_id).with_for_update(key_share=True))
    ).scalar_one_or_none()
    if device is None:
        raise not_found("Терминал не найден")
    if action in _DISRUPTIVE_ACTIONS and not force:
        busy = await ctx.session.scalar(
            select(func.count()).select_from(Exam).where(Exam.device_id == device.id, Exam.state == "in_progress")
        )
        if busy:
            raise DomainError(
                "device_busy", "На терминале идёт осмотр. Дождитесь его окончания или подтвердите прерывание"
            )
    queued = await ctx.session.scalar(
        select(func.count())
        .select_from(DeviceTask)
        .where(DeviceTask.device_id == device.id, DeviceTask.action == action, DeviceTask.state == "queued")
    )
    if queued:
        raise DomainError("already_queued", "Такое задание уже ждёт терминала")
    task = DeviceTask(device_id=device.id, action=action, requested_by=staff_id)
    ctx.session.add(task)
    await ctx.session.flush()
    command = DeviceCommand(device_id=device.id, type="maintenance", payload={"task_id": task.id, "action": action})
    ctx.session.add(command)
    await ctx.session.flush()
    task.command_id = command.id
    ctx.notify(f"device:{device.id}")
    await audit(
        ctx, "staff", staff_id, "maintenance_requested", device=device.serial, kind=action, task=task.id, force=force
    )
    return task


async def maintenance_result(
    ctx: Ctx, device_id: int, task_id: int, ok: bool, detail: str, report: dict[str, Any] | None
) -> None:
    """Терминал отчитался о задании. Повторный отчёт о том же задании ничего не меняет."""
    task = (
        await ctx.session.execute(
            select(DeviceTask)
            .where(DeviceTask.id == task_id, DeviceTask.device_id == device_id)
            .with_for_update(key_share=True)
        )
    ).scalar_one_or_none()
    if task is None:
        raise not_found("Задание не найдено")
    if task.command_id is not None:
        # Команда выполнена — снимаем её с очереди. Иначе после перезапуска терминал получил бы
        # её снова и перезапускался бы по кругу.
        await ctx.session.execute(
            update(Device)
            .where(Device.id == device_id, Device.cmd_ack < task.command_id)
            .values(cmd_ack=task.command_id)
        )
    if task.state not in ("queued", "expired"):
        return
    task.state = "done" if ok else "failed"
    task.finished_at = utcnow()
    task.detail = detail.strip()[:2000]
    task.report = report
    await audit(ctx, "device", device_id, "maintenance_done", task=task.id, kind=task.action, ok=ok)


# --------------------------------------------------------------------------
# Фоновый надзор
# --------------------------------------------------------------------------


async def watchdog_tick(ctx: Ctx) -> dict[str, int]:
    """Закрыть брошенные осмотры, вернуть в очередь зависшие, прибрать просроченные коды."""
    settings = ctx.settings
    now = utcnow()
    stats = {"expired": 0, "unblocked": 0, "released": 0, "repeats_missed": 0, "tasks_expired": 0}

    # Окно повторного измерения закрылось, а человек не подошёл: дальше идём с первым результатом.
    overdue = (
        await ctx.session.execute(
            select(ExamStep.id, ExamStep.exam_id).where(ExamStep.status == "repeat", ExamStep.repeat_until < now)
        )
    ).all()
    for step_id, exam_id in overdue:
        exam = (
            await ctx.session.execute(
                select(Exam).where(Exam.id == exam_id).with_for_update(skip_locked=True, key_share=True)
            )
        ).scalar_one_or_none()
        # Осмотр на паузе тоже ждёт повтора: закрытие окна разрешаем и для него.
        if exam is None or exam.state not in ("in_progress", "paused"):
            continue
        # Шаги меняются только под блокировкой осмотра — перечитываем уже под ней.
        step = (
            await ctx.session.execute(
                select(ExamStep).where(ExamStep.id == step_id).execution_options(populate_existing=True)
            )
        ).scalar_one()
        if step.status == "repeat" and step.repeat_until is not None and step.repeat_until < now:
            await _repeat_missed(ctx, exam, step, actor=("system", None))
            stats["repeats_missed"] += 1

    awaiting_repeat = select(ExamStep.id).where(ExamStep.exam_id == Exam.id, ExamStep.status == "repeat").exists()
    stale = (
        (
            await ctx.session.execute(
                select(Exam)
                .where(
                    Exam.state == "in_progress",
                    Exam.updated_at < now - timedelta(seconds=settings.exam_idle_timeout_s),
                    # Кто ждёт повторного измерения, тот не «бросил» осмотр: его срок — окно повтора.
                    ~awaiting_repeat,
                )
                .with_for_update(skip_locked=True, key_share=True)
            )
        )
        .scalars()
        .all()
    )
    for exam in stale:
        await cancel_exam(ctx, exam, "idle_timeout", actor=("system", None))
        stats["expired"] += 1

    stuck = (
        (
            await ctx.session.execute(
                select(Exam)
                .where(Exam.state == "finishing", Exam.submitted_at < now - timedelta(seconds=settings.finish_grace_s))
                .with_for_update(skip_locked=True, key_share=True)
            )
        )
        .scalars()
        .all()
    )
    for exam in stuck:
        _to_queue(ctx, exam, video_missing=True)
        await audit(ctx, "system", None, "video_timeout", exam.id)
        stats["unblocked"] += 1

    forgotten = (
        (
            await ctx.session.execute(
                select(Exam)
                .where(
                    Exam.state == "in_review",
                    Exam.claimed_at < now - timedelta(seconds=settings.review_claim_timeout_s),
                )
                .with_for_update(skip_locked=True, key_share=True)
            )
        )
        .scalars()
        .all()
    )
    for exam in forgotten:
        medic_id = exam.medic_id
        _release(ctx, exam)
        await audit(ctx, "system", None, "review_timeout", exam.id, medic=medic_id)
        stats["released"] += 1

    # Задание на обслуживание, которого терминал так и не забрал, снимаем: перезагрузка,
    # «догнавшая» терминал через сутки после просьбы, никому не нужна.
    lost = (
        (
            await ctx.session.execute(
                select(DeviceTask)
                .where(
                    DeviceTask.state == "queued",
                    DeviceTask.created_at < now - timedelta(seconds=settings.maintenance_ttl_s),
                )
                .with_for_update(skip_locked=True, key_share=True)
            )
        )
        .scalars()
        .all()
    )
    for task in lost:
        task.state = "expired"
        task.finished_at = now
        task.detail = "Терминал не вышел на связь"
        if task.command_id is not None:
            await ctx.session.execute(delete(DeviceCommand).where(DeviceCommand.id == task.command_id))
        stats["tasks_expired"] += 1

    day_ago = now - timedelta(days=1)
    await ctx.session.execute(delete(OtpCode).where(OtpCode.expires_at < day_ago))
    await ctx.session.execute(delete(AuthSession).where(AuthSession.expires_at < day_ago))
    # Команды нужны терминалу минуты, а не дни: всё подтверждённое и старое убираем.
    await ctx.session.execute(delete(DeviceCommand).where(DeviceCommand.created_at < day_ago))
    return stats


async def purge_expired_media(ctx: Ctx, limit: int = 500) -> int:
    """Удалить файлы, у которых вышел срок хранения. Запись о файле остаётся — с отметкой об удалении."""
    now = utcnow()
    rows = (
        (
            await ctx.session.execute(
                select(Media)
                .where(Media.expires_at < now, Media.deleted_at.is_(None))
                .limit(limit)
                .with_for_update(skip_locked=True, key_share=True)
            )
        )
        .scalars()
        .all()
    )
    for media in rows:
        if media.storage_key:
            ctx.storage.delete(media.storage_key)
        media.deleted_at = now
    return len(rows)
