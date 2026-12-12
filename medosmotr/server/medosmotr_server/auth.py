"""Кто обращается к API: терминал, водитель или сотрудник."""

from __future__ import annotations

import hmac
import logging
import time
from dataclasses import dataclass
from datetime import timedelta

from fastapi import Depends, Request
from sqlalchemy import select

from .db import Ctx, Runtime
from .errors import DomainError
from .models import AuthSession, Device, Employee, OtpCode, StaffUser, utcnow
from .security import hash_token, new_otp, new_token, normalize_phone, verify_password

log = logging.getLogger("medosmotr.auth")


def runtime(request: Request) -> Runtime:
    return request.app.state.rt


@dataclass(frozen=True)
class DeviceIdentity:
    id: int
    serial: str
    org_id: int


@dataclass(frozen=True)
class DriverIdentity:
    employee_id: int
    org_id: int


@dataclass(frozen=True)
class StaffIdentity:
    id: int
    role: str
    full_name: str


def _unauthorized(message: str = "Требуется вход") -> DomainError:
    return DomainError("unauthorized", message, 401)


def _credentials(request: Request, scheme: str) -> str:
    header = request.headers.get("authorization", "")
    got_scheme, _, value = header.partition(" ")
    if got_scheme.lower() != scheme or not value:
        raise _unauthorized()
    return value.strip()


async def require_device(request: Request) -> DeviceIdentity:
    """Authorization: Device <серийный номер>:<ключ>"""
    serial, _, key = _credentials(request, "device").partition(":")
    async with runtime(request).read() as session:
        device = (await session.execute(select(Device).where(Device.serial == serial))).scalar_one_or_none()
    if device is None or not hmac.compare_digest(device.key_hash, hash_token(key)):
        raise _unauthorized("Терминал не опознан")
    return DeviceIdentity(id=device.id, serial=device.serial, org_id=device.org_id)


async def _session_subject(request: Request, subject_type: str) -> int:
    token = _credentials(request, "bearer")
    async with runtime(request).read() as session:
        row = (
            await session.execute(
                select(AuthSession).where(
                    AuthSession.token_hash == hash_token(token),
                    AuthSession.subject_type == subject_type,
                    AuthSession.revoked_at.is_(None),
                    AuthSession.expires_at > utcnow(),
                )
            )
        ).scalar_one_or_none()
    if row is None:
        raise _unauthorized()
    return row.subject_id


async def require_driver(request: Request) -> DriverIdentity:
    employee_id = await _session_subject(request, "employee")
    async with runtime(request).read() as session:
        employee = (await session.execute(select(Employee).where(Employee.id == employee_id))).scalar_one_or_none()
    if employee is None or not employee.is_active:
        raise _unauthorized("Учётная запись отключена")
    return DriverIdentity(employee_id=employee.id, org_id=employee.org_id)


async def _require_staff(request: Request) -> StaffIdentity:
    staff_id = await _session_subject(request, "staff")
    async with runtime(request).read() as session:
        user = (await session.execute(select(StaffUser).where(StaffUser.id == staff_id))).scalar_one_or_none()
    if user is None or not user.is_active:
        raise _unauthorized("Учётная запись отключена")
    return StaffIdentity(id=user.id, role=user.role, full_name=user.full_name)


async def require_medic(staff: StaffIdentity = Depends(_require_staff)) -> StaffIdentity:
    if staff.role != "medic":
        raise DomainError("forbidden", "Доступно только медработнику", 403)
    return staff


async def require_admin(staff: StaffIdentity = Depends(_require_staff)) -> StaffIdentity:
    if staff.role != "admin":
        raise DomainError("forbidden", "Доступно только администратору", 403)
    return staff


require_staff = _require_staff


# --------------------------------------------------------------------------
# Вход водителя по коду из SMS
# --------------------------------------------------------------------------


class SmsSender:
    """Отправка SMS. Здесь — заглушка, пишущая код в журнал сервера.

    В проде заменить на шлюз оператора (у него должен быть договор и серверы в РФ).
    """

    async def send(self, phone: str, text: str) -> None:
        log.warning("SMS на %s: %s", phone, text)


async def request_otp(ctx: Ctx, phone_raw: str, sms: SmsSender) -> str | None:
    """Выслать код. В режиме разработки возвращает его, чтобы не зависеть от SMS-шлюза."""
    settings = ctx.settings
    phone = normalize_phone(phone_raw)
    if phone is None:
        raise DomainError("bad_phone", "Проверьте номер телефона", 422)
    now = utcnow()
    last = (
        await ctx.session.execute(select(OtpCode).where(OtpCode.phone == phone).order_by(OtpCode.id.desc()).limit(1))
    ).scalar_one_or_none()
    if last is not None and (now - last.created_at).total_seconds() < settings.otp_resend_after_s:
        raise DomainError("too_often", "Код уже отправлен. Повторно — через полминуты", 429)

    employee = (
        await ctx.session.execute(select(Employee).where(Employee.phone == phone, Employee.is_active.is_(True)))
    ).scalar_one_or_none()
    code = new_otp()
    # Запись создаётся и для незнакомого номера: снаружи не должно быть видно,
    # зарегистрирован он или нет, а частые запросы всё равно ограничиваются.
    ctx.session.add(
        OtpCode(
            phone=phone,
            code_hash=hash_token(f"{phone}:{code}") if employee else hash_token(new_token()),
            expires_at=now + timedelta(seconds=settings.otp_ttl_s),
        )
    )
    if employee is None:
        return None
    await sms.send(phone, f"Код для входа в медосмотр: {code}")
    return code if settings.dev_mode else None


async def verify_otp(ctx: Ctx, phone_raw: str, code: str) -> tuple[str, Employee] | None:
    """Проверить код. None — код не подошёл (счётчик попыток при этом сохраняется)."""
    settings = ctx.settings
    phone = normalize_phone(phone_raw)
    if phone is None:
        return None
    now = utcnow()
    otp = (
        await ctx.session.execute(
            select(OtpCode)
            .where(OtpCode.phone == phone, OtpCode.used_at.is_(None), OtpCode.expires_at > now)
            .order_by(OtpCode.id.desc())
            .limit(1)
            .with_for_update(key_share=True)
        )
    ).scalar_one_or_none()
    if otp is None or otp.attempts >= settings.otp_max_attempts:
        return None
    otp.attempts += 1
    if not hmac.compare_digest(otp.code_hash, hash_token(f"{phone}:{code.strip()}")):
        return None
    employee = (
        await ctx.session.execute(select(Employee).where(Employee.phone == phone, Employee.is_active.is_(True)))
    ).scalar_one_or_none()
    if employee is None:
        return None
    otp.used_at = now
    token = new_token()
    ctx.session.add(
        AuthSession(
            token_hash=hash_token(token),
            subject_type="employee",
            subject_id=employee.id,
            expires_at=now + timedelta(days=settings.driver_session_days),
        )
    )
    return token, employee


# --------------------------------------------------------------------------
# Вход сотрудника по логину и паролю
# --------------------------------------------------------------------------


class LoginThrottle:
    """Замедляет подбор пароля: после 5 неудач подряд — пауза в минуту.

    Счётчик живёт в памяти процесса. При нескольких процессах сервера его
    нужно перенести в общее хранилище.
    """

    MAX_FAILURES = 5
    LOCK_SECONDS = 60.0

    def __init__(self) -> None:
        self._failures: dict[str, tuple[int, float]] = {}

    def check(self, login: str) -> None:
        count, since = self._failures.get(login, (0, 0.0))
        if count >= self.MAX_FAILURES and time.monotonic() - since < self.LOCK_SECONDS:
            raise DomainError("too_many_attempts", "Слишком много попыток. Подождите минуту", 429)

    def failed(self, login: str) -> None:
        count, since = self._failures.get(login, (0, 0.0))
        if time.monotonic() - since > self.LOCK_SECONDS:
            count = 0
        self._failures[login] = (count + 1, time.monotonic())

    def succeeded(self, login: str) -> None:
        self._failures.pop(login, None)


async def staff_login(ctx: Ctx, login: str, password: str, throttle: LoginThrottle) -> tuple[str, StaffUser] | None:
    login = login.strip().lower()
    throttle.check(login)
    user = (await ctx.session.execute(select(StaffUser).where(StaffUser.login == login))).scalar_one_or_none()
    if user is None or not user.is_active or not verify_password(password, user.password_hash):
        throttle.failed(login)
        return None
    throttle.succeeded(login)
    token = new_token()
    ctx.session.add(
        AuthSession(
            token_hash=hash_token(token),
            subject_type="staff",
            subject_id=user.id,
            expires_at=utcnow() + timedelta(hours=ctx.settings.staff_session_hours),
        )
    )
    return token, user


async def logout(ctx: Ctx, request: Request) -> None:
    token = _credentials(request, "bearer")
    row = (
        await ctx.session.execute(select(AuthSession).where(AuthSession.token_hash == hash_token(token)))
    ).scalar_one_or_none()
    if row is not None and row.revoked_at is None:
        row.revoked_at = utcnow()
