"""API администратора: журнал осмотров, сотрудники, терминалы."""

from __future__ import annotations

import csv
import io
from datetime import date, datetime, time, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from .. import conclusion, exams
from ..auth import StaffIdentity, require_admin, runtime
from ..errors import DomainError, not_found
from ..models import Device, DeviceTask, Employee, Exam, Organization, StaffUser, utcnow
from ..security import hash_password, hash_token, new_token, normalize_phone, normalize_snils, sign_media_url
from ..storage import MediaTooLarge
from ..views import iso

router = APIRouter(prefix="/api/admin", tags=["Администратор"])

STATE_TITLES = {
    "in_progress": "Идёт",
    "finishing": "Сохраняется",
    "awaiting_medic": "Ждёт медработника",
    "in_review": "У медработника",
    "completed": "Завершён",
    "cancelled": "Отменён",
    "expired": "Брошен",
}
DECISION_TITLES = {"admitted": "Допущен", "not_admitted": "Не допущен"}


# --------------------------------------------------------------------------
# Журнал
# --------------------------------------------------------------------------


def _day_bounds(day_from: date | None, day_to: date | None, tz: ZoneInfo) -> tuple[datetime, datetime]:
    """Границы периода: сутки считаются по местному времени, а не по UTC."""
    today = datetime.now(tz).date()
    start = datetime.combine(day_from or today, time.min, tzinfo=tz)
    end = datetime.combine((day_to or day_from or today) + timedelta(days=1), time.min, tzinfo=tz)
    return start.astimezone(timezone.utc), end.astimezone(timezone.utc)


async def _journal(
    request: Request,
    day_from: date | None,
    day_to: date | None,
    org_id: int | None,
    decision: str | None,
    limit: int,
    offset: int,
) -> tuple[list[dict[str, Any]], int]:
    tz = ZoneInfo("Europe/Moscow")
    start, end = _day_bounds(day_from, day_to, tz)
    conditions = [Exam.created_at >= start, Exam.created_at < end]
    if org_id is not None:
        conditions.append(Exam.org_id == org_id)
    if decision in DECISION_TITLES:
        conditions.append(Exam.decision == decision)
    async with runtime(request).read() as session:
        total = await session.scalar(select(func.count()).select_from(Exam).where(*conditions)) or 0
        rows = (
            await session.execute(
                select(Exam, Employee, Organization, Device, StaffUser)
                .join(Employee, Employee.id == Exam.employee_id)
                .join(Organization, Organization.id == Exam.org_id)
                .join(Device, Device.id == Exam.device_id)
                .outerjoin(StaffUser, StaffUser.id == Exam.medic_id)
                .where(*conditions)
                .order_by(Exam.created_at.desc())
                .limit(limit)
                .offset(offset)
            )
        ).all()
    items = []
    for exam, employee, org, device, medic in rows:
        items.append(
            {
                "id": exam.id,
                "created_at": iso(exam.created_at),
                "created_local": exam.created_at.astimezone(tz).strftime("%d.%m.%Y %H:%M"),
                "kind_title": exams.EXAM_KINDS.get(exam.kind, exam.kind),
                "state": exam.state,
                "state_title": STATE_TITLES.get(exam.state, exam.state),
                "employee": {
                    "id": employee.id,
                    "full_name": employee.full_name,
                    "personnel_no": employee.personnel_no,
                    "birth_date": employee.birth_date.isoformat() if employee.birth_date else None,
                    "sex": employee.sex,
                },
                "org_name": org.name,
                "device_serial": device.serial,
                "results": exam.results or {},
                "complaints": exam.complaints,
                "flags": exam.flags or [],
                "decision": exam.decision,
                "decision_title": DECISION_TITLES.get(exam.decision or "", ""),
                "reasons": [conclusion.REASONS.get(r, r) for r in exam.decision_reasons or []],
                "comment": exam.decision_comment,
                "medic_name": medic.full_name if medic else None,
                "decided_at": iso(exam.decided_at),
                "decided_local": exam.decided_at.astimezone(tz).strftime("%d.%m.%Y %H:%M") if exam.decided_at else "",
                "examinee_ack_local": exam.examinee_ack_at.astimezone(tz).strftime("%d.%m.%Y %H:%M")
                if exam.examinee_ack_at
                else "",
                "conclusion_no": exam.conclusion_no,
                "signature_format": exam.signature_format,
                "record": conclusion.journal_record(
                    exam.kind, exam.decision, exam.decision_reasons or [], exam.decision_comment or ""
                )
                if exam.decision
                else "",
                "signer": exam.signer,
            }
        )
    return items, total


@router.get("/exams")
async def list_exams(
    request: Request,
    day_from: date | None = None,
    day_to: date | None = None,
    org_id: int | None = None,
    decision: str | None = None,
    limit: int = 100,
    offset: int = 0,
    _: StaffIdentity = Depends(require_admin),
) -> dict:
    items, total = await _journal(request, day_from, day_to, org_id, decision, min(max(limit, 1), 500), max(offset, 0))
    return {"items": items, "total": total}


def _num(value: Any, digits: int) -> str:
    return f"{float(value):.{digits}f}".replace(".", ",")


@router.get("/exams.csv")
async def export_exams(
    request: Request,
    day_from: date | None = None,
    day_to: date | None = None,
    org_id: int | None = None,
    decision: str | None = None,
    _: StaffIdentity = Depends(require_admin),
) -> Response:
    """Журнал за период в CSV для Excel (разделитель — точка с запятой, кодировка UTF-8 с BOM)."""
    items, _total = await _journal(request, day_from, day_to, org_id, decision, 50_000, 0)
    buf = io.StringIO()
    writer = csv.writer(buf, delimiter=";", lineterminator="\r\n")
    writer.writerow(
        [
            "Дата и время осмотра",
            "Вид осмотра",
            "ФИО",
            "Пол",
            "Дата рождения",
            "Табельный номер",
            "Организация",
            "Терминал",
            "Жалобы",
            "Алкоголь, мг/л",
            "АД, мм рт. ст.",
            "Пульс, уд/мин",
            "Температура, °C",
            "Состояние",
            "Заключение",
            "Причины недопуска",
            "Комментарий",
            "Медработник",
            "Дата и время заключения",
            "Работник ознакомлен",
            "Номер заключения",
            "Вид подписи",
            "Запись в журнале",
            "Номер сертификата подписи",
            "Сертификат действует с",
            "Сертификат действует по",
        ]
    )
    for item in items:
        results = item["results"]
        bp = results.get("blood_pressure")
        complaints = item["complaints"]
        signer = item["signer"] or {}
        writer.writerow(
            [
                item["created_local"],
                item["kind_title"],
                item["employee"]["full_name"],
                item["employee"]["sex"] or "",
                item["employee"]["birth_date"] or "",
                item["employee"]["personnel_no"] or "",
                item["org_name"],
                item["device_serial"],
                ("Есть: " + complaints.get("text", "") if complaints.get("has_complaints") else "Нет")
                if complaints
                else "",
                _num(results["alcohol"]["mg_per_l"], 2) if "alcohol" in results else "",
                f"{bp['systolic']}/{bp['diastolic']}" if bp else "",
                bp["pulse"] if bp else "",
                _num(results["temperature"]["celsius"], 1) if "temperature" in results else "",
                item["state_title"],
                item["decision_title"],
                ", ".join(item["reasons"]),
                item["comment"],
                item["medic_name"] or "",
                item["decided_local"],
                item["examinee_ack_local"],
                item["conclusion_no"] or "",
                item["signature_format"] or "",
                item["record"],
                signer.get("serial") or "",
                (signer.get("not_before") or "")[:10],
                (signer.get("not_after") or "")[:10],
            ]
        )
    body = "﻿" + buf.getvalue()
    return Response(
        content=body.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="zhurnal-osmotrov.csv"'},
    )


@router.get("/stats")
async def stats(request: Request, _: StaffIdentity = Depends(require_admin)) -> dict:
    """Сводка за сегодня."""
    rt = runtime(request)
    start, end = _day_bounds(None, None, ZoneInfo("Europe/Moscow"))
    now = utcnow()
    async with rt.read() as session:
        by_state = dict(
            (
                await session.execute(
                    select(Exam.state, func.count())
                    .where(Exam.created_at >= start, Exam.created_at < end)
                    .group_by(Exam.state)
                )
            ).all()
        )
        by_decision = dict(
            (
                await session.execute(
                    select(Exam.decision, func.count())
                    .where(Exam.created_at >= start, Exam.created_at < end, Exam.decision.is_not(None))
                    .group_by(Exam.decision)
                )
            ).all()
        )
        decided = (
            await session.execute(
                select(Exam.submitted_at, Exam.decided_at).where(
                    Exam.created_at >= start, Exam.created_at < end, Exam.decided_at.is_not(None)
                )
            )
        ).all()
        online_since = now - timedelta(seconds=rt.settings.device_offline_after_s)
        devices_total = await session.scalar(select(func.count()).select_from(Device)) or 0
        devices_online = (
            await session.scalar(select(func.count()).select_from(Device).where(Device.last_seen_at > online_since))
            or 0
        )
    waits = sorted((d - s).total_seconds() for s, d in decided if s and d)
    return {
        "today_total": sum(by_state.values()),
        "by_state": by_state,
        "admitted": by_decision.get("admitted", 0),
        "not_admitted": by_decision.get("not_admitted", 0),
        "waiting": by_state.get("awaiting_medic", 0) + by_state.get("in_review", 0),
        # Сколько времени проходит от конца измерений до решения медработника.
        "decision_wait_median_s": round(waits[len(waits) // 2]) if waits else None,
        "decision_wait_p95_s": round(waits[min(len(waits) - 1, int(len(waits) * 0.95))]) if waits else None,
        "devices_total": devices_total,
        "devices_online": devices_online,
    }


# --------------------------------------------------------------------------
# Организации и сотрудники
# --------------------------------------------------------------------------


@router.get("/organizations")
async def list_orgs(request: Request, _: StaffIdentity = Depends(require_admin)) -> dict:
    async with runtime(request).read() as session:
        rows = (await session.execute(select(Organization).order_by(Organization.name))).scalars().all()
    return {"items": [{"id": o.id, "name": o.name, "inn": o.inn} for o in rows]}


class OrgIn(BaseModel):
    name: str = Field(min_length=1, max_length=300)
    inn: str | None = Field(default=None, max_length=12)


@router.post("/organizations")
async def create_org(body: OrgIn, request: Request, admin: StaffIdentity = Depends(require_admin)) -> dict:
    async with runtime(request).uow() as ctx:
        org = Organization(name=body.name.strip(), inn=body.inn)
        ctx.session.add(org)
        await ctx.session.flush()
        await exams.audit(ctx, "staff", admin.id, "org_created", org=org.id)
        return {"id": org.id, "name": org.name, "inn": org.inn}


def _employee_row(employee: Employee, org_name: str, rt: Any) -> dict[str, Any]:
    return {
        "id": employee.id,
        "org_id": employee.org_id,
        "org_name": org_name,
        "full_name": employee.full_name,
        "birth_date": employee.birth_date.isoformat() if employee.birth_date else None,
        "sex": employee.sex,
        "personnel_no": employee.personnel_no,
        "position": employee.position,
        "snils": employee.snils,
        "license_no": employee.license_no,
        "phone": employee.phone,
        "is_active": employee.is_active,
        "consent_given": employee.consent_at is not None,
        "norms": employee.norms or {},
        "photo_url": sign_media_url(rt.settings.secret_key, f"emp-{employee.id}", rt.settings.media_url_ttl_s)
        if employee.photo_key
        else None,
    }


@router.get("/employees")
async def list_employees(
    request: Request, org_id: int | None = None, _: StaffIdentity = Depends(require_admin)
) -> dict:
    rt = runtime(request)
    query = select(Employee, Organization.name).join(Organization, Organization.id == Employee.org_id)
    if org_id is not None:
        query = query.where(Employee.org_id == org_id)
    async with rt.read() as session:
        rows = (await session.execute(query.order_by(Employee.full_name).limit(2000))).all()
    return {"items": [_employee_row(e, name, rt) for e, name in rows]}


class EmployeeIn(BaseModel):
    org_id: int
    full_name: str = Field(min_length=3, max_length=300)
    phone: str = Field(min_length=5, max_length=30)
    birth_date: date | None = None
    sex: str | None = Field(default=None, pattern="^[мж]$")
    personnel_no: str | None = Field(default=None, max_length=64)
    position: str | None = Field(default=None, max_length=200)
    snils: str | None = Field(default=None, max_length=20)
    license_no: str | None = Field(default=None, max_length=20)


def _snils(raw: str | None) -> str | None:
    if raw is None or not raw.strip():
        return None
    snils = normalize_snils(raw)
    if snils is None:
        raise DomainError("bad_snils", "Проверьте СНИЛС: в номере 11 цифр, последние две — контрольные", 422)
    return snils


@router.post("/employees")
async def create_employee(body: EmployeeIn, request: Request, admin: StaffIdentity = Depends(require_admin)) -> dict:
    rt = runtime(request)
    phone = normalize_phone(body.phone)
    if phone is None:
        raise DomainError("bad_phone", "Проверьте номер телефона", 422)
    snils = _snils(body.snils)
    try:
        async with rt.uow() as ctx:
            org = (
                await ctx.session.execute(select(Organization).where(Organization.id == body.org_id))
            ).scalar_one_or_none()
            if org is None:
                raise not_found("Организация не найдена")
            employee = Employee(
                org_id=org.id,
                full_name=" ".join(body.full_name.split()),
                phone=phone,
                birth_date=body.birth_date,
                sex=body.sex,
                personnel_no=body.personnel_no,
                position=body.position,
                snils=snils,
                license_no=" ".join(body.license_no.split()) if body.license_no else None,
            )
            ctx.session.add(employee)
            await ctx.session.flush()
            await exams.audit(ctx, "staff", admin.id, "employee_created", employee=employee.id)
            return _employee_row(employee, org.name, rt)
    except IntegrityError:
        raise DomainError("phone_taken", "Сотрудник с таким номером телефона уже есть") from None


class EmployeePatch(BaseModel):
    is_active: bool | None = None
    full_name: str | None = Field(default=None, min_length=3, max_length=300)
    personnel_no: str | None = Field(default=None, max_length=64)
    position: str | None = Field(default=None, max_length=200)
    snils: str | None = Field(default=None, max_length=20)
    license_no: str | None = Field(default=None, max_length=20)


@router.patch("/employees/{employee_id}")
async def patch_employee(
    employee_id: int, body: EmployeePatch, request: Request, admin: StaffIdentity = Depends(require_admin)
) -> dict:
    rt = runtime(request)
    async with rt.uow() as ctx:
        row = (
            await ctx.session.execute(
                select(Employee, Organization.name)
                .join(Organization, Organization.id == Employee.org_id)
                .where(Employee.id == employee_id)
                .with_for_update(of=Employee, key_share=True)
            )
        ).first()
        if row is None:
            raise not_found("Сотрудник не найден")
        employee, org_name = row
        changes = body.model_dump(exclude_none=True)
        if "snils" in changes:
            changes["snils"] = _snils(changes["snils"])
        for key, value in changes.items():
            setattr(employee, key, value)
        await exams.audit(ctx, "staff", admin.id, "employee_changed", employee=employee.id, fields=sorted(changes))
        return _employee_row(employee, org_name, rt)


@router.put("/employees/{employee_id}/photo", status_code=204)
async def put_employee_photo(employee_id: int, request: Request, admin: StaffIdentity = Depends(require_admin)) -> None:
    """Эталонное фото (JPEG) для сверки личности. Тело запроса — сам файл."""
    rt = runtime(request)
    if request.headers.get("content-type", "").split(";")[0].strip() != "image/jpeg":
        raise DomainError("bad_media", "Нужен файл JPEG", 422)
    async with rt.read() as session:
        exists = await session.scalar(select(Employee.id).where(Employee.id == employee_id))
    if exists is None:
        raise not_found("Сотрудник не найден")
    key = f"employees/{employee_id}/photo-{new_token()[:8]}.jpg"
    try:
        await rt.storage.write_stream(key, request.stream(), 10 * 1024 * 1024)
    except MediaTooLarge:
        raise DomainError("too_large", "Фото больше 10 МБ", 413) from None
    async with rt.uow() as ctx:
        employee = (
            await ctx.session.execute(
                select(Employee).where(Employee.id == employee_id).with_for_update(key_share=True)
            )
        ).scalar_one()
        old_key, employee.photo_key = employee.photo_key, key
        await exams.audit(ctx, "staff", admin.id, "employee_photo_changed", employee=employee.id)
    if old_key:
        rt.storage.delete(old_key)


# --------------------------------------------------------------------------
# Терминалы
# --------------------------------------------------------------------------


def _device_row(device: Device, org_name: str, rt: Any) -> dict[str, Any]:
    now = utcnow()
    online = device.last_seen_at is not None and (now - device.last_seen_at).total_seconds() < (
        rt.settings.device_offline_after_s
    )
    return {
        "id": device.id,
        "serial": device.serial,
        "org_id": device.org_id,
        "org_name": org_name,
        "location": device.location,
        "model": device.model,
        "sw_version": device.sw_version,
        "sw_checksum": device.sw_checksum,
        "conditions": device.conditions or {},
        "health": device.health or {},
        "instruments": device.instruments or [],
        "last_seen_at": iso(device.last_seen_at),
        "online": online,
        "is_active": device.is_active,
        "blocked": exams.blocked_reason(device, rt.settings, now.date()),
    }


@router.get("/devices")
async def list_devices(request: Request, _: StaffIdentity = Depends(require_admin)) -> dict:
    rt = runtime(request)
    async with rt.read() as session:
        rows = (
            await session.execute(
                select(Device, Organization.name)
                .join(Organization, Organization.id == Device.org_id)
                .order_by(Device.serial)
            )
        ).all()
    return {"items": [_device_row(d, name, rt) for d, name in rows]}


class DeviceIn(BaseModel):
    serial: str = Field(min_length=2, max_length=64, pattern=r"^[A-Za-z0-9_.-]+$")
    org_id: int
    location: str = Field(default="", max_length=300)


@router.post("/devices")
async def create_device(body: DeviceIn, request: Request, admin: StaffIdentity = Depends(require_admin)) -> dict:
    """Завести терминал. Ключ показывается один раз — в базе хранится только его хеш."""
    rt = runtime(request)
    key = new_token()
    try:
        async with rt.uow() as ctx:
            org = (
                await ctx.session.execute(select(Organization).where(Organization.id == body.org_id))
            ).scalar_one_or_none()
            if org is None:
                raise not_found("Организация не найдена")
            device = Device(serial=body.serial, org_id=org.id, location=body.location, key_hash=hash_token(key))
            ctx.session.add(device)
            await ctx.session.flush()
            await exams.audit(ctx, "staff", admin.id, "device_created", device=device.serial)
            return {**_device_row(device, org.name, rt), "key": key}
    except IntegrityError:
        raise DomainError("serial_taken", "Терминал с таким номером уже есть") from None


class DevicePatch(BaseModel):
    is_active: bool | None = None
    location: str | None = Field(default=None, max_length=300)


@router.patch("/devices/{device_id}")
async def patch_device(
    device_id: int, body: DevicePatch, request: Request, admin: StaffIdentity = Depends(require_admin)
) -> dict:
    rt = runtime(request)
    async with rt.uow() as ctx:
        row = (
            await ctx.session.execute(
                select(Device, Organization.name)
                .join(Organization, Organization.id == Device.org_id)
                .where(Device.id == device_id)
                .with_for_update(of=Device, key_share=True)
            )
        ).first()
        if row is None:
            raise not_found("Терминал не найден")
        device, org_name = row
        changes = body.model_dump(exclude_none=True)
        for key, value in changes.items():
            setattr(device, key, value)
        await exams.audit(ctx, "staff", admin.id, "device_changed", device=device.serial, fields=sorted(changes))
        return _device_row(device, org_name, rt)


def _task_row(task: DeviceTask, staff_name: str | None) -> dict[str, Any]:
    return {
        "id": task.id,
        "action": task.action,
        "title": exams.MAINTENANCE_ACTIONS.get(task.action, task.action),
        "state": task.state,
        "requested_by": staff_name or "",
        "created_at": iso(task.created_at),
        "finished_at": iso(task.finished_at),
        "detail": task.detail,
        "report": task.report,
    }


@router.get("/devices/{device_id}/maintenance")
async def list_maintenance(device_id: int, request: Request, _: StaffIdentity = Depends(require_admin)) -> dict:
    """Что можно попросить у терминала и чем кончились последние просьбы."""
    rt = runtime(request)
    async with rt.read() as session:
        rows = (
            await session.execute(
                select(DeviceTask, StaffUser.full_name)
                .outerjoin(StaffUser, StaffUser.id == DeviceTask.requested_by)
                .where(DeviceTask.device_id == device_id)
                .order_by(DeviceTask.id.desc())
                .limit(20)
            )
        ).all()
    return {
        "actions": [{"code": code, "title": title} for code, title in exams.MAINTENANCE_ACTIONS.items()],
        "items": [_task_row(task, name) for task, name in rows],
    }


class MaintenanceIn(BaseModel):
    action: str = Field(max_length=30)
    # Перезапуск и перезагрузка обрывают идущий осмотр — это нужно подтвердить явно.
    force: bool = False


@router.post("/devices/{device_id}/maintenance")
async def request_maintenance(
    device_id: int, body: MaintenanceIn, request: Request, admin: StaffIdentity = Depends(require_admin)
) -> dict:
    """Попросить терминал об одном из действий по обслуживанию. Кто и что просил — остаётся в журнале."""
    async with runtime(request).uow() as ctx:
        task = await exams.request_maintenance(ctx, admin.id, device_id, body.action, force=body.force)
        return _task_row(task, admin.full_name)


# --------------------------------------------------------------------------
# Сотрудники системы (медработники, администраторы)
# --------------------------------------------------------------------------


@router.get("/staff")
async def list_staff(request: Request, _: StaffIdentity = Depends(require_admin)) -> dict:
    async with runtime(request).read() as session:
        rows = (await session.execute(select(StaffUser).order_by(StaffUser.full_name))).scalars().all()
    return {
        "items": [
            {
                "id": u.id,
                "login": u.login,
                "full_name": u.full_name,
                "role": u.role,
                "is_active": u.is_active,
                "snils": u.snils,
                "cert_thumbprint": u.cert_thumbprint,
            }
            for u in rows
        ]
    }


class StaffIn(BaseModel):
    login: str = Field(min_length=3, max_length=100, pattern=r"^[a-z0-9_.-]+$")
    password: str = Field(min_length=8, max_length=200)
    full_name: str = Field(min_length=3, max_length=300)
    role: str = Field(pattern="^(medic|admin)$")
    snils: str | None = Field(default=None, max_length=20)
    cert_thumbprint: str | None = Field(default=None, max_length=100)


@router.post("/staff")
async def create_staff(body: StaffIn, request: Request, admin: StaffIdentity = Depends(require_admin)) -> dict:
    snils = _snils(body.snils)
    try:
        async with runtime(request).uow() as ctx:
            user = StaffUser(
                login=body.login,
                password_hash=hash_password(body.password),
                full_name=" ".join(body.full_name.split()),
                role=body.role,
                snils=snils,
                cert_thumbprint=body.cert_thumbprint,
            )
            ctx.session.add(user)
            await ctx.session.flush()
            await exams.audit(ctx, "staff", admin.id, "staff_created", user=user.id, role=user.role)
            return {"id": user.id, "login": user.login, "full_name": user.full_name, "role": user.role}
    except IntegrityError:
        raise DomainError("login_taken", "Такой логин уже занят") from None
