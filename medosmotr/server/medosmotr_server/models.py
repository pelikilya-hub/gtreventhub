"""Модель данных.

Связи между таблицами намеренно не объявлены как relationship: в асинхронном
SQLAlchemy ленивые подгрузки запрещены, и явные запросы читаются проще.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime, timezone
from typing import Any

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.types import TypeDecorator


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_id() -> str:
    return str(uuid.uuid4())


class UTCDateTime(TypeDecorator):
    """Время всегда хранится в UTC и всегда возвращается с часовым поясом.

    SQLite пояс не хранит, поэтому без этой обёртки в разработке и в проде
    получались бы разные типы.
    """

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value: datetime | None, dialect: Any) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError("время без часового пояса в базу не пишем")
        return value.astimezone(timezone.utc)

    def process_result_value(self, value: datetime | None, dialect: Any) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)


JsonType = JSON().with_variant(JSONB(), "postgresql")
BigIntPk = BigInteger().with_variant(Integer(), "sqlite")


class Base(DeclarativeBase):
    pass


class Organization(Base):
    """Работодатель (автопредприятие), чьи водители проходят осмотры."""

    __tablename__ = "organizations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(300))
    inn: Mapped[str | None] = mapped_column(String(12))
    timezone: Mapped[str] = mapped_column(String(64), default="Europe/Moscow")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class Employee(Base):
    """Водитель. Заводится работодателем заранее: самому зарегистрироваться нельзя."""

    __tablename__ = "employees"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    org_id: Mapped[int] = mapped_column(ForeignKey("organizations.id"), index=True)
    full_name: Mapped[str] = mapped_column(String(300))
    birth_date: Mapped[date | None] = mapped_column(Date)
    sex: Mapped[str | None] = mapped_column(String(1))  # 'м' / 'ж'
    personnel_no: Mapped[str | None] = mapped_column(String(64))
    position: Mapped[str | None] = mapped_column(String(200))
    # СНИЛС (11 цифр) и номер водительского удостоверения: по ним сведения об осмотре
    # сопоставляются с путевым листом при передаче в систему Минтранса.
    snils: Mapped[str | None] = mapped_column(String(11))
    license_no: Mapped[str | None] = mapped_column(String(20))
    phone: Mapped[str] = mapped_column(String(20), unique=True)
    # Эталонное фото для сверки личности медработником.
    photo_key: Mapped[str | None] = mapped_column(String(300))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    consent_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    consent_version: Mapped[str | None] = mapped_column(String(32))
    # Индивидуальные границы нормы, которые задаёт медработник: {"sys_max": 150, ...}
    norms: Mapped[dict[str, Any] | None] = mapped_column(JsonType)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class StaffUser(Base):
    """Медработник или администратор."""

    __tablename__ = "staff_users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    login: Mapped[str] = mapped_column(String(100), unique=True)
    password_hash: Mapped[str] = mapped_column(String(300))
    full_name: Mapped[str] = mapped_column(String(300))
    role: Mapped[str] = mapped_column(String(20))  # 'medic' | 'admin'
    snils: Mapped[str | None] = mapped_column(String(11))
    # Отпечаток сертификата УКЭП медработника.
    cert_thumbprint: Mapped[str | None] = mapped_column(String(100))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class Device(Base):
    """Терминал медосмотра."""

    __tablename__ = "devices"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    serial: Mapped[str] = mapped_column(String(64), unique=True)
    org_id: Mapped[int] = mapped_column(ForeignKey("organizations.id"), index=True)
    location: Mapped[str] = mapped_column(String(300), default="")
    key_hash: Mapped[str] = mapped_column(String(64))
    model: Mapped[str] = mapped_column(String(100), default="")
    sw_version: Mapped[str] = mapped_column(String(50), default="")
    # Контрольная сумма программы терминала — сверяется со списком выпущенных версий.
    sw_checksum: Mapped[str] = mapped_column(String(64), default="")
    # Что терминал сообщил о своих приборах: модель, заводской номер, срок поверки.
    instruments: Mapped[list[Any]] = mapped_column(JsonType, default=list)
    # Условия работы по последнему сообщению терминала: воздух, свет, корпус, часы.
    # {"ambient_c": 22.5, "humidity_pct": 45, "lux": 420, "case_closed": true,
    #  "clock_synced": true, "clock_skew_s": 0.2, "at": "..."}
    conditions: Mapped[dict[str, Any] | None] = mapped_column(JsonType)
    # Самочувствие самого терминала по последнему сообщению: сколько работает программа,
    # свободное место, очередь неотправленных файлов, температура процессора.
    # {"uptime_s": 8040, "disk_free_mb": 21480, "spool_files": 0, "cpu_temp_c": 51.0, ...}
    health: Mapped[dict[str, Any] | None] = mapped_column(JsonType)
    last_seen_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    # Действующий код из QR на экране терминала и предыдущий, который ещё доживает
    # свой срок. Код одноразовый и доказывает, что человек стоит у прибора.
    pair_hash: Mapped[str | None] = mapped_column(String(64), index=True)
    pair_expires_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    pair_prev_hash: Mapped[str | None] = mapped_column(String(64), index=True)
    pair_prev_expires_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    # Номер последней команды, которую терминал подтвердил.
    cmd_ack: Mapped[int] = mapped_column(BigIntPk, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class OtpCode(Base):
    __tablename__ = "otp_codes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    phone: Mapped[str] = mapped_column(String(20), index=True)
    code_hash: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    used_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class AuthSession(Base):
    """Сессия водителя или сотрудника. В базе лежит только хеш токена."""

    __tablename__ = "auth_sessions"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    subject_type: Mapped[str] = mapped_column(String(20))  # 'employee' | 'staff'
    subject_id: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime)
    revoked_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class Exam(Base):
    """Один медосмотр от сканирования QR до подписанного заключения."""

    __tablename__ = "exams"
    __table_args__ = (
        Index("ix_exams_state_submitted", "state", "submitted_at"),
        Index("ix_exams_employee_created", "employee_id", "created_at"),
        Index("ix_exams_org_created", "org_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    kind: Mapped[str] = mapped_column(String(20))  # pre_trip | post_trip | pre_shift | post_shift
    org_id: Mapped[int] = mapped_column(ForeignKey("organizations.id"))
    device_id: Mapped[int] = mapped_column(ForeignKey("devices.id"), index=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"))
    # Каким был терминал в момент осмотра: модель, версия и контрольная сумма программы,
    # условия в помещении. Терминал потом могут обновить или перенести — осмотр это помнит.
    device_state: Mapped[dict[str, Any] | None] = mapped_column(JsonType)
    # in_progress → finishing → awaiting_medic → in_review → completed; либо cancelled / expired
    state: Mapped[str] = mapped_column(String(20), default="in_progress")
    # Растёт при каждом изменении: по нему клиенты понимают, что пора перерисоваться.
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    device_started_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    submitted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    claimed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    decided_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    medic_id: Mapped[int | None] = mapped_column(ForeignKey("staff_users.id"))
    # {"has_complaints": bool, "text": str}
    complaints: Mapped[dict[str, Any] | None] = mapped_column(JsonType)
    # Последние результаты по каждому измерению — чтобы журнал не собирать из сырых записей.
    results: Mapped[dict[str, Any]] = mapped_column(JsonType, default=dict)
    flags: Mapped[list[Any]] = mapped_column(JsonType, default=list)
    decision: Mapped[str | None] = mapped_column(String(20))  # admitted | not_admitted
    decision_reasons: Mapped[list[Any]] = mapped_column(JsonType, default=list)
    decision_comment: Mapped[str] = mapped_column(Text, default="")
    conclusion_no: Mapped[str | None] = mapped_column(String(40), unique=True)
    # Точный текст, который подписал медработник, его хеш и сама подпись.
    signed_payload: Mapped[str | None] = mapped_column(Text)
    signed_hash: Mapped[str | None] = mapped_column(String(64))
    signature: Mapped[str | None] = mapped_column(Text)
    signature_format: Mapped[str | None] = mapped_column(String(30))
    # Сертификат подписи: номер, срок действия, владелец (для отметки в путевом листе).
    signer: Mapped[dict[str, Any] | None] = mapped_column(JsonType)
    cancel_reason: Mapped[str | None] = mapped_column(String(50))
    # Простая электронная подпись работника об ознакомлении с заключением (266н, п. 22):
    # момент подтверждения и хеш именно того текста заключения, который он подтвердил
    # на своём телефоне (вошёл по коду из SMS — это и есть ПЭП).
    examinee_ack_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    examinee_ack_hash: Mapped[str | None] = mapped_column(String(64))


class ExamStep(Base):
    """Измерение, которое выполняет терминал в рамках осмотра."""

    __tablename__ = "exam_steps"
    __table_args__ = (UniqueConstraint("exam_id", "kind"),)

    id: Mapped[int] = mapped_column(BigIntPk, primary_key=True)
    exam_id: Mapped[str] = mapped_column(ForeignKey("exams.id"), index=True)
    kind: Mapped[str] = mapped_column(String(30))
    position: Mapped[int] = mapped_column(Integer)
    # pending|running|done|failed|repeat. repeat — результат вне нормы, назначено повторное измерение.
    status: Mapped[str] = mapped_column(String(20), default="pending")
    attempts: Mapped[int] = mapped_column(Integer, default=0)  # сколько раз измерение запускалось
    failures: Mapped[int] = mapped_column(Integer, default=0)  # сколько раз оно не удалось
    # Повторные измерения давления и пульса (пункт 12 Порядка): сколько сделано,
    # в какое окно можно сделать следующее, и не пропущено ли оно.
    repeats: Mapped[int] = mapped_column(Integer, default=0)
    repeat_from: Mapped[datetime | None] = mapped_column(UTCDateTime)
    repeat_until: Mapped[datetime | None] = mapped_column(UTCDateTime)
    repeat_missed: Mapped[bool] = mapped_column(Boolean, default=False)
    error: Mapped[str | None] = mapped_column(String(300))
    # Что сейчас происходит на приборе: {"stage": "...", "message": "...", "percent": 40}
    progress: Mapped[dict[str, Any] | None] = mapped_column(JsonType)
    started_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    finished_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class Measurement(Base):
    """Сырой результат измерения. Хранятся все попытки, а не только последняя."""

    __tablename__ = "measurements"
    # Одна попытка измерения — одна запись. Если терминал из-за обрыва связи прислал
    # результат дважды, второй раз база его не примет (см. exams.add_measurement).
    __table_args__ = (UniqueConstraint("exam_id", "kind", "attempt"),)

    id: Mapped[int] = mapped_column(BigIntPk, primary_key=True)
    exam_id: Mapped[str] = mapped_column(ForeignKey("exams.id"), index=True)
    kind: Mapped[str] = mapped_column(String(30))
    attempt: Mapped[int] = mapped_column(Integer)
    data: Mapped[dict[str, Any]] = mapped_column(JsonType)
    # Каким прибором измерено: модель, заводской номер, срок поверки.
    instrument: Mapped[dict[str, Any]] = mapped_column(JsonType, default=dict)
    taken_at: Mapped[datetime] = mapped_column(UTCDateTime)
    received_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class Media(Base):
    """Видеозапись осмотра или фото."""

    __tablename__ = "media"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    exam_id: Mapped[str] = mapped_column(ForeignKey("exams.id"), index=True)
    kind: Mapped[str] = mapped_column(String(20))  # video | photo
    content_type: Mapped[str] = mapped_column(String(100))
    storage_key: Mapped[str] = mapped_column(String(300))
    size: Mapped[int | None] = mapped_column(BigInteger)
    sha256: Mapped[str | None] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    uploaded_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    expires_at: Mapped[datetime | None] = mapped_column(UTCDateTime, index=True)
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class DeviceCommand(Base):
    """Очередь команд терминалу. Терминал забирает их долгим запросом."""

    __tablename__ = "device_commands"

    id: Mapped[int] = mapped_column(BigIntPk, primary_key=True)
    device_id: Mapped[int] = mapped_column(ForeignKey("devices.id"), index=True)
    exam_id: Mapped[str | None] = mapped_column(String(36))
    type: Mapped[str] = mapped_column(String(30))
    payload: Mapped[dict[str, Any]] = mapped_column(JsonType, default=dict)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class DeviceTask(Base):
    """Задание на удалённое обслуживание терминала: кто попросил, что сделать и чем кончилось.

    Действия — только из короткого списка (exams.MAINTENANCE_ACTIONS). Произвольных команд
    сервер терминалу не передаёт: взломанный сервер не должен превращаться в удалённую консоль.
    """

    __tablename__ = "device_tasks"

    id: Mapped[int] = mapped_column(BigIntPk, primary_key=True)
    device_id: Mapped[int] = mapped_column(ForeignKey("devices.id"), index=True)
    action: Mapped[str] = mapped_column(String(30))
    # queued — ждёт терминала; done — выполнено; failed — терминал отказал или не смог;
    # expired — терминал так и не вышел на связь
    state: Mapped[str] = mapped_column(String(20), default="queued")
    requested_by: Mapped[int | None] = mapped_column(ForeignKey("staff_users.id"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    finished_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    # Номер команды в очереди терминала: по нему команда снимается, когда пришёл ответ.
    command_id: Mapped[int | None] = mapped_column(BigIntPk)
    detail: Mapped[str] = mapped_column(Text, default="")
    # Отчёт терминала о себе (для действия diagnostics): сведения о системе и хвост журнала.
    report: Mapped[dict[str, Any] | None] = mapped_column(JsonType)


class AuditEvent(Base):
    """Журнал действий: кто, что и когда сделал с осмотром."""

    __tablename__ = "audit_events"

    id: Mapped[int] = mapped_column(BigIntPk, primary_key=True)
    ts: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)
    actor_type: Mapped[str] = mapped_column(String(20))  # device | employee | staff | system
    actor_id: Mapped[int | None] = mapped_column(Integer)
    action: Mapped[str] = mapped_column(String(50))
    exam_id: Mapped[str | None] = mapped_column(String(36), index=True)
    data: Mapped[dict[str, Any]] = mapped_column(JsonType, default=dict)
