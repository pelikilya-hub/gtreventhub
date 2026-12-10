"""Представления осмотра для разных ролей: что видит водитель, а что — медработник."""

from __future__ import annotations

import math
from datetime import date, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from . import conclusion, rules
from .config import Settings
from .exams import EXAM_KINDS
from .models import Device, Employee, Exam, ExamStep, Measurement, Media, Organization, StaffUser, utcnow
from .security import sign_media_url


def iso(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def _age(birth: date | None, today: date) -> int | None:
    if birth is None:
        return None
    return today.year - birth.year - ((today.month, today.day) < (birth.month, birth.day))


def _steps_view(steps: list[ExamStep], results: dict[str, Any]) -> list[dict[str, Any]]:
    now = utcnow()

    def seconds(moment: datetime | None) -> int | None:
        return None if moment is None else max(0, math.ceil((moment - now).total_seconds()))

    return [
        {
            "kind": s.kind,
            "status": s.status,
            "attempts": s.attempts,
            "failures": s.failures,
            "error": s.error,
            "progress": s.progress if s.status == "running" else None,
            "result": results.get(s.kind) if s.status in ("done", "repeat") else None,
            # Повторное измерение: сколько уже сделано, через сколько секунд можно и сколько осталось до конца окна.
            "repeats": s.repeats,
            "repeat_in_s": seconds(s.repeat_from) if s.status == "repeat" else None,
            "repeat_left_s": seconds(s.repeat_until) if s.status == "repeat" else None,
            "repeat_missed": s.repeat_missed,
        }
        for s in steps
    ]


def _decision_view(exam: Exam, medic_name: str | None) -> dict[str, Any] | None:
    if exam.decision is None:
        return None
    return {
        "result": exam.decision,
        "reasons": [{"code": r, "title": conclusion.REASONS.get(r, r)} for r in exam.decision_reasons or []],
        "comment": exam.decision_comment,
        "medic_name": medic_name,
        "decided_at": iso(exam.decided_at),
        "conclusion_no": exam.conclusion_no,
        "signature_format": exam.signature_format,
        # Ознакомление работника (ПЭП, 266н п. 22): момент подтверждения или None.
        "acknowledged_at": iso(exam.examinee_ack_at),
        "record": conclusion.journal_record(
            exam.kind, exam.decision, exam.decision_reasons or [], exam.decision_comment or ""
        ),
    }


async def _steps(session: AsyncSession, exam_id: str) -> list[ExamStep]:
    rows = await session.execute(select(ExamStep).where(ExamStep.exam_id == exam_id).order_by(ExamStep.position))
    return list(rows.scalars())


async def _medic_name(session: AsyncSession, medic_id: int | None) -> str | None:
    if medic_id is None:
        return None
    return await session.scalar(select(StaffUser.full_name).where(StaffUser.id == medic_id))


async def driver_view(session: AsyncSession, exam: Exam, settings: Settings) -> dict[str, Any]:
    device = (await session.execute(select(Device).where(Device.id == exam.device_id))).scalar_one()
    steps = await _steps(session, exam.id)
    return {
        "id": exam.id,
        "version": exam.version,
        "kind": exam.kind,
        "kind_title": EXAM_KINDS.get(exam.kind, exam.kind),
        "state": exam.state,
        "created_at": iso(exam.created_at),
        "device": {"serial": device.serial, "location": device.location},
        "device_ready": exam.device_started_at is not None,
        "complaints_done": exam.complaints is not None,
        "steps": _steps_view(steps, exam.results or {}),
        "max_attempts": settings.step_max_attempts,
        "cancel_reason": exam.cancel_reason,
        "decision": _decision_view(exam, await _medic_name(session, exam.medic_id)),
    }


async def medic_view(session: AsyncSession, exam: Exam, settings: Settings) -> dict[str, Any]:
    now = utcnow()
    employee = (await session.execute(select(Employee).where(Employee.id == exam.employee_id))).scalar_one()
    org = (await session.execute(select(Organization).where(Organization.id == exam.org_id))).scalar_one()
    device = (await session.execute(select(Device).where(Device.id == exam.device_id))).scalar_one()
    steps = await _steps(session, exam.id)
    measurements = (
        (await session.execute(select(Measurement).where(Measurement.exam_id == exam.id).order_by(Measurement.id)))
        .scalars()
        .all()
    )
    media = (
        (
            await session.execute(
                select(Media)
                .where(Media.exam_id == exam.id, Media.uploaded_at.is_not(None), Media.deleted_at.is_(None))
                .order_by(Media.created_at)
            )
        )
        .scalars()
        .all()
    )
    history = (
        (
            await session.execute(
                select(Exam)
                .where(Exam.employee_id == employee.id, Exam.id != exam.id, Exam.state == "completed")
                .order_by(Exam.created_at.desc())
                .limit(10)
            )
        )
        .scalars()
        .all()
    )

    def media_url(media_id: str) -> str:
        return sign_media_url(settings.secret_key, media_id, settings.media_url_ttl_s)

    return {
        "id": exam.id,
        "version": exam.version,
        "kind": exam.kind,
        "kind_title": EXAM_KINDS.get(exam.kind, exam.kind),
        "state": exam.state,
        "created_at": iso(exam.created_at),
        "submitted_at": iso(exam.submitted_at),
        "claimed_at": iso(exam.claimed_at),
        "waiting_s": int((now - exam.submitted_at).total_seconds()) if exam.submitted_at else None,
        "employee": {
            "id": employee.id,
            "full_name": employee.full_name,
            "birth_date": employee.birth_date.isoformat() if employee.birth_date else None,
            "age": _age(employee.birth_date, now.date()),
            "sex": employee.sex,
            "personnel_no": employee.personnel_no,
            "position": employee.position,
            "org_name": org.name,
            "photo_url": media_url(f"emp-{employee.id}") if employee.photo_key else None,
            "individual_norms": employee.norms or {},
        },
        "device": {
            "serial": device.serial,
            "location": device.location,
            "model": (exam.device_state or {}).get("model") or device.model,
            "sw_version": (exam.device_state or {}).get("sw_version") or device.sw_version,
            # Условия в помещении и состояние терминала на момент осмотра.
            "conditions": (exam.device_state or {}).get("conditions") or {},
        },
        "norms": rules.norms_for(employee.norms, settings).as_dict(),
        "complaints": exam.complaints,
        "steps": _steps_view(steps, exam.results or {}),
        "results": exam.results or {},
        "measurements": [
            {
                "kind": m.kind,
                "attempt": m.attempt,
                "data": m.data,
                "instrument": m.instrument,
                "taken_at": iso(m.taken_at),
            }
            for m in measurements
        ],
        "flags": exam.flags or [],
        "media": [
            {"id": m.id, "kind": m.kind, "content_type": m.content_type, "size": m.size, "url": media_url(m.id)}
            for m in media
        ],
        "video_ready": any(m.kind == "video" for m in media),
        "require_video": settings.require_video,
        "history": [
            {
                "id": h.id,
                "created_at": iso(h.created_at),
                "kind_title": EXAM_KINDS.get(h.kind, h.kind),
                "results": h.results or {},
                "decision": h.decision,
                "reasons": [conclusion.REASONS.get(r, r) for r in h.decision_reasons or []],
            }
            for h in history
        ],
        "decision": _decision_view(exam, await _medic_name(session, exam.medic_id)),
        "reasons_catalog": [{"code": code, "title": title} for code, title in conclusion.REASONS.items()],
    }


async def queue_view(session: AsyncSession, medic_id: int) -> dict[str, Any]:
    now = utcnow()
    waiting, oldest = (
        await session.execute(select(func.count(), func.min(Exam.submitted_at)).where(Exam.state == "awaiting_medic"))
    ).one()
    mine = (
        (
            await session.execute(
                select(Exam.id).where(Exam.state == "in_review", Exam.medic_id == medic_id).order_by(Exam.claimed_at)
            )
        )
        .scalars()
        .first()
    )
    in_review = await session.scalar(select(func.count()).select_from(Exam).where(Exam.state == "in_review"))
    return {
        "waiting": waiting,
        "oldest_wait_s": int((now - oldest).total_seconds()) if oldest else 0,
        "in_review": in_review,
        "my_exam_id": mine,
    }


def queue_signature(view: dict[str, Any]) -> tuple[Any, ...]:
    """То, изменение чего должно разбудить ждущий экран очереди."""
    return (view["waiting"], view["in_review"], view["my_exam_id"])
