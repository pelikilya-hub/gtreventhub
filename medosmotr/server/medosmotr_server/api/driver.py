"""API приложения водителя (открывается в браузере телефона по QR-коду)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy import select

from .. import auth, exams, views
from ..auth import DriverIdentity, require_driver, runtime
from ..errors import DomainError, not_found
from ..hub import long_poll
from ..models import Employee, Exam, Organization, utcnow

router = APIRouter(prefix="/api/driver", tags=["Водитель"])


class PairIn(BaseModel):
    token: str = Field(min_length=8, max_length=200)


@router.post("/pair")
async def pair(body: PairIn, request: Request) -> dict:
    """Проверить код из QR и показать, к какому терминалу подошёл человек. Вход не нужен."""
    async with runtime(request).uow() as ctx:
        device, org = await exams.peek_pairing(ctx, body.token)
        return {"device": {"serial": device.serial, "location": device.location, "org_name": org.name}}


class CodeIn(BaseModel):
    phone: str = Field(min_length=5, max_length=30)


@router.post("/auth/code")
async def auth_code(body: CodeIn, request: Request) -> dict:
    rt = runtime(request)
    async with rt.uow() as ctx:
        dev_code = await auth.request_otp(ctx, body.phone, request.app.state.sms)
    # Ответ одинаков для знакомого и незнакомого номера.
    result: dict[str, Any] = {"sent": True, "resend_after_s": rt.settings.otp_resend_after_s}
    if dev_code is not None:
        result["dev_code"] = dev_code
    return result


class VerifyIn(BaseModel):
    phone: str = Field(min_length=5, max_length=30)
    code: str = Field(min_length=4, max_length=10)


@router.post("/auth/verify")
async def auth_verify(body: VerifyIn, request: Request) -> dict:
    # Счётчик попыток должен сохраниться и при неверном коде, поэтому ошибка
    # поднимается уже после фиксации транзакции.
    async with runtime(request).uow() as ctx:
        result = await auth.verify_otp(ctx, body.phone, body.code)
    if result is None:
        raise DomainError("bad_code", "Неверный или просроченный код", 401)
    token, employee = result
    return {"token": token, "employee": _employee_view(employee)}


@router.post("/auth/logout", status_code=204)
async def auth_logout(request: Request, _: DriverIdentity = Depends(require_driver)) -> None:
    async with runtime(request).uow() as ctx:
        await auth.logout(ctx, request)


def _employee_view(employee: Employee) -> dict[str, Any]:
    return {
        "id": employee.id,
        "full_name": employee.full_name,
        "short_name": exams.short_name(employee.full_name),
        "consent_given": employee.consent_at is not None,
    }


@router.get("/me")
async def me(request: Request, driver: DriverIdentity = Depends(require_driver)) -> dict:
    """Кто вошёл и нет ли у него незавершённого осмотра (чтобы продолжить после перезагрузки страницы)."""
    async with runtime(request).read() as session:
        employee = (await session.execute(select(Employee).where(Employee.id == driver.employee_id))).scalar_one()
        org = (await session.execute(select(Organization).where(Organization.id == employee.org_id))).scalar_one()
        open_exam = (
            (
                await session.execute(
                    select(Exam.id)
                    .where(
                        Exam.employee_id == employee.id,
                        Exam.state.in_(("in_progress", "paused", "finishing", "awaiting_medic", "in_review")),
                    )
                    .order_by(Exam.created_at.desc())
                )
            )
            .scalars()
            .first()
        )
        return {
            "employee": _employee_view(employee),
            "org_name": org.name,
            "open_exam_id": open_exam,
            "consent_version": exams.CONSENT_VERSION,
            "exam_kinds": [{"code": code, "title": title} for code, title in exams.EXAM_KINDS.items()],
        }


@router.post("/consent", status_code=204)
async def consent(request: Request, driver: DriverIdentity = Depends(require_driver)) -> None:
    async with runtime(request).uow() as ctx:
        employee = (
            await ctx.session.execute(
                select(Employee).where(Employee.id == driver.employee_id).with_for_update(key_share=True)
            )
        ).scalar_one()
        employee.consent_at = utcnow()
        employee.consent_version = exams.CONSENT_VERSION
        await exams.audit(ctx, "employee", employee.id, "consent_given", version=exams.CONSENT_VERSION)


class ExamCreateIn(BaseModel):
    token: str = Field(min_length=8, max_length=200)
    kind: str = "pre_trip"


@router.post("/exams")
async def create_exam(body: ExamCreateIn, request: Request, driver: DriverIdentity = Depends(require_driver)) -> dict:
    rt = runtime(request)
    async with rt.uow() as ctx:
        exam = await exams.create_exam(ctx, driver.employee_id, body.token, body.kind)
        return await views.driver_view(ctx.session, exam, rt.settings)


async def _own_exam_view(request: Request, exam_id: str, driver: DriverIdentity) -> dict[str, Any]:
    rt = runtime(request)
    async with rt.read() as session:
        exam = (await session.execute(select(Exam).where(Exam.id == exam_id))).scalar_one_or_none()
        if exam is None or exam.employee_id != driver.employee_id:
            raise not_found("Осмотр не найден")
        return await views.driver_view(session, exam, rt.settings)


@router.get("/exams/{exam_id}")
async def get_exam(
    exam_id: str,
    request: Request,
    v: int = -1,
    wait: float = 0,
    driver: DriverIdentity = Depends(require_driver),
) -> dict:
    """Состояние осмотра. С параметрами v и wait ждёт, пока версия не станет отличной от v."""
    rt = runtime(request)
    return await long_poll(
        rt.hub,
        f"exam:{exam_id}",
        lambda: _own_exam_view(request, exam_id, driver),
        lambda view: view["version"] != v,
        min(max(wait, 0.0), rt.settings.longpoll_max_wait_s),
        lambda: rt.recheck_s,
        request.is_disconnected,
    )


class ComplaintsIn(BaseModel):
    has_complaints: bool
    text: str = Field(default="", max_length=2000)


@router.post("/exams/{exam_id}/complaints")
async def complaints(
    exam_id: str, body: ComplaintsIn, request: Request, driver: DriverIdentity = Depends(require_driver)
) -> dict:
    rt = runtime(request)
    async with rt.uow() as ctx:
        exam = await exams.set_complaints(ctx, driver.employee_id, exam_id, body.has_complaints, body.text)
        return await views.driver_view(ctx.session, exam, rt.settings)


@router.post("/exams/{exam_id}/steps/{kind}/start")
async def start_step(
    exam_id: str, kind: str, request: Request, driver: DriverIdentity = Depends(require_driver)
) -> dict:
    rt = runtime(request)
    async with rt.uow() as ctx:
        exam = await exams.start_step(ctx, driver.employee_id, exam_id, kind)
        return await views.driver_view(ctx.session, exam, rt.settings)


@router.post("/exams/{exam_id}/steps/{kind}/skip-repeat")
async def skip_repeat(
    exam_id: str, kind: str, request: Request, driver: DriverIdentity = Depends(require_driver)
) -> dict:
    """Отказаться от повторного измерения: медработник будет решать по первому результату."""
    rt = runtime(request)
    async with rt.uow() as ctx:
        exam = await exams.skip_repeat(ctx, driver.employee_id, exam_id, kind)
        return await views.driver_view(ctx.session, exam, rt.settings)


@router.post("/exams/{exam_id}/cancel")
async def cancel(exam_id: str, request: Request, driver: DriverIdentity = Depends(require_driver)) -> dict:
    rt = runtime(request)
    async with rt.uow() as ctx:
        exam = await exams.cancel_by_employee(ctx, driver.employee_id, exam_id)
        return await views.driver_view(ctx.session, exam, rt.settings)


@router.post("/exams/{exam_id}/resume")
async def resume(
    exam_id: str, body: PairIn, request: Request, driver: DriverIdentity = Depends(require_driver)
) -> dict:
    """Вернуться к повторному измерению давления: снова отсканировать QR того же терминала."""
    rt = runtime(request)
    async with rt.uow() as ctx:
        exam = await exams.resume(ctx, driver.employee_id, exam_id, body.token)
        return await views.driver_view(ctx.session, exam, rt.settings)


@router.post("/exams/{exam_id}/acknowledge")
async def acknowledge(exam_id: str, request: Request, driver: DriverIdentity = Depends(require_driver)) -> dict:
    """Работник подтверждает ознакомление с заключением (простая электронная подпись, 266н п. 22)."""
    rt = runtime(request)
    async with rt.uow() as ctx:
        exam = await exams.acknowledge(ctx, driver.employee_id, exam_id)
        return await views.driver_view(ctx.session, exam, rt.settings)
