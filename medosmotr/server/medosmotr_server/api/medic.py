"""API рабочего места медработника."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy import select

from .. import auth, exams, views
from ..auth import StaffIdentity, require_medic, require_staff, runtime
from ..errors import DomainError, not_found
from ..hub import long_poll
from ..models import Employee, Exam

router = APIRouter(prefix="/api/medic", tags=["Медработник"])
staff_router = APIRouter(prefix="/api/staff", tags=["Сотрудники"])


class LoginIn(BaseModel):
    login: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=1, max_length=200)


@staff_router.post("/login")
async def login(body: LoginIn, request: Request) -> dict:
    """Общий вход для медработника и администратора."""
    async with runtime(request).uow() as ctx:
        result = await auth.staff_login(ctx, body.login, body.password, request.app.state.login_throttle)
    if result is None:
        raise DomainError("bad_credentials", "Неверный логин или пароль", 401)
    token, user = result
    return {"token": token, "user": {"id": user.id, "full_name": user.full_name, "role": user.role}}


@staff_router.get("/me")
async def me(request: Request, staff: StaffIdentity = Depends(require_staff)) -> dict:
    # signing: чем здесь подписывается заключение — dev (заглушка), cades (УКЭП) или unavailable.
    return {"id": staff.id, "full_name": staff.full_name, "role": staff.role, "signing": runtime(request).signing_mode}


@staff_router.post("/logout", status_code=204)
async def logout(request: Request, _: StaffIdentity = Depends(require_staff)) -> None:
    async with runtime(request).uow() as ctx:
        await auth.logout(ctx, request)


@router.get("/queue")
async def queue(
    request: Request,
    sig: str = "",
    wait: float = 0,
    medic: StaffIdentity = Depends(require_medic),
) -> dict:
    """Сколько осмотров ждёт. С параметрами sig и wait — ждёт изменения очереди."""
    rt = runtime(request)

    async def fetch() -> dict[str, Any]:
        async with rt.read() as session:
            view = await views.queue_view(session, medic.id)
        view["sig"] = "-".join(str(part) for part in views.queue_signature(view))
        return view

    return await long_poll(
        rt.hub,
        "queue",
        fetch,
        lambda view: view["sig"] != sig,
        min(max(wait, 0.0), rt.settings.longpoll_max_wait_s),
        lambda: rt.recheck_s,
        request.is_disconnected,
    )


@router.post("/queue/claim")
async def claim(request: Request, medic: StaffIdentity = Depends(require_medic)) -> dict:
    """Взять следующий осмотр. exam: null — очередь пуста."""
    rt = runtime(request)
    async with rt.uow() as ctx:
        exam = await exams.claim_next(ctx, medic.id)
        if exam is None:
            return {"exam": None}
        return {"exam": await views.medic_view(ctx.session, exam, rt.settings)}


@router.get("/exams/{exam_id}")
async def get_exam(
    exam_id: str,
    request: Request,
    v: int = -1,
    wait: float = 0,
    medic: StaffIdentity = Depends(require_medic),
) -> dict:
    rt = runtime(request)

    async def fetch() -> dict[str, Any]:
        async with rt.read() as session:
            exam = (await session.execute(select(Exam).where(Exam.id == exam_id))).scalar_one_or_none()
            # Медработник видит осмотр, который у него в работе, и свои завершённые.
            if exam is None or exam.medic_id != medic.id:
                raise not_found("Осмотр не найден")
            return await views.medic_view(session, exam, rt.settings)

    return await long_poll(
        rt.hub,
        f"exam:{exam_id}",
        fetch,
        lambda view: view["version"] != v,
        min(max(wait, 0.0), rt.settings.longpoll_max_wait_s),
        lambda: rt.recheck_s,
        request.is_disconnected,
    )


@router.post("/exams/{exam_id}/release", status_code=204)
async def release(exam_id: str, request: Request, medic: StaffIdentity = Depends(require_medic)) -> None:
    async with runtime(request).uow() as ctx:
        await exams.release(ctx, medic.id, exam_id)


class PrepareIn(BaseModel):
    decision: Literal["admitted", "not_admitted"]
    reasons: list[str] = Field(default_factory=list, max_length=10)
    comment: str = Field(default="", max_length=2000)


@router.post("/exams/{exam_id}/decision/prepare")
async def prepare(
    exam_id: str, body: PrepareIn, request: Request, medic: StaffIdentity = Depends(require_medic)
) -> dict:
    """Шаг 1: сервер формирует точный текст заключения для подписи."""
    async with runtime(request).uow() as ctx:
        return await exams.prepare_decision(ctx, medic.id, exam_id, body.decision, body.reasons, body.comment)


class CommitIn(BaseModel):
    payload_sha256: str = Field(min_length=64, max_length=64)
    # Отсоединённая подпись УКЭП (CAdES-BES) в base64. В режиме разработки можно не передавать.
    signature: str | None = Field(default=None, max_length=200_000)


@router.post("/exams/{exam_id}/decision/commit")
async def commit(exam_id: str, body: CommitIn, request: Request, medic: StaffIdentity = Depends(require_medic)) -> dict:
    """Шаг 2: принять подпись этого текста и закрыть осмотр."""
    rt = runtime(request)
    async with rt.uow() as ctx:
        exam = await exams.commit_decision(ctx, medic.id, exam_id, body.payload_sha256, body.signature)
        return await views.medic_view(ctx.session, exam, rt.settings)


class NormsIn(BaseModel):
    sys_min: int | None = Field(default=None, ge=60, le=200)
    sys_max: int | None = Field(default=None, ge=80, le=260)
    dia_min: int | None = Field(default=None, ge=30, le=140)
    dia_max: int | None = Field(default=None, ge=50, le=180)
    pulse_min: int | None = Field(default=None, ge=30, le=120)
    pulse_max: int | None = Field(default=None, ge=50, le=200)


@router.put("/employees/{employee_id}/norms", status_code=204)
async def set_norms(
    employee_id: int, body: NormsIn, request: Request, medic: StaffIdentity = Depends(require_medic)
) -> None:
    """Индивидуальные границы нормы давления и пульса для конкретного человека."""
    async with runtime(request).uow() as ctx:
        employee = (
            await ctx.session.execute(
                select(Employee).where(Employee.id == employee_id).with_for_update(key_share=True)
            )
        ).scalar_one_or_none()
        if employee is None:
            raise not_found("Сотрудник не найден")
        norms = body.model_dump(exclude_none=True)
        for low, high in (("sys_min", "sys_max"), ("dia_min", "dia_max"), ("pulse_min", "pulse_max")):
            if low in norms and high in norms and norms[low] >= norms[high]:
                raise DomainError("bad_norms", "Нижняя граница должна быть меньше верхней", 422)
        employee.norms = norms or None
        await exams.audit(ctx, "staff", medic.id, "norms_changed", employee=employee.id, norms=norms)
