"""API терминала.

Терминал сам ходит на сервер (исходящие запросы проходят через любой NAT и
мобильную сеть), а команды получает долгим запросом /commands.
"""

from __future__ import annotations

import json
from datetime import date, datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy import select, update

from .. import exams
from ..auth import DeviceIdentity, require_device, runtime
from ..errors import DomainError, not_found
from ..hub import long_poll
from ..models import Device, DeviceCommand, Exam, Media
from ..storage import MediaTooLarge

router = APIRouter(prefix="/api/device", tags=["Терминал"])


class InstrumentIn(BaseModel):
    kind: str = Field(max_length=30)
    driver: str = Field(default="", max_length=50)
    model: str = Field(default="", max_length=100)
    serial: str = Field(default="", max_length=100)
    # Дата, до которой действует поверка прибора.
    verified_until: date | None = None
    ok: bool = True
    detail: str = Field(default="", max_length=300)


class ConditionsIn(BaseModel):
    """Условия работы терминала. Чего терминал не знает, того не присылает."""

    ambient_c: float | None = Field(default=None, ge=-60, le=100)
    humidity_pct: float | None = Field(default=None, ge=0, le=100)
    lux: float | None = Field(default=None, ge=0, le=200_000)
    case_closed: bool | None = None
    clock_synced: bool | None = None


class HealthIn(BaseModel):
    """Самочувствие терминала: по этим числам администратор видит беду раньше, чем она случится."""

    uptime_s: int | None = Field(default=None, ge=0)  # сколько работает программа терминала
    boot_s: int | None = Field(default=None, ge=0)  # сколько работает сам компьютер
    disk_free_mb: int | None = Field(default=None, ge=0)
    spool_files: int | None = Field(default=None, ge=0)  # файлы, ещё не отправленные на сервер
    spool_mb: int | None = Field(default=None, ge=0)
    cpu_temp_c: float | None = Field(default=None, ge=-60, le=200)
    mem_free_mb: int | None = Field(default=None, ge=0)
    load1: float | None = Field(default=None, ge=0)
    remote_access: bool | None = None  # открыт ли сейчас удалённый доступ


class HeartbeatIn(BaseModel):
    sw_version: str = Field(default="", max_length=50)
    sw_checksum: str = Field(default="", max_length=64)
    model: str = Field(default="", max_length=100)
    conditions: ConditionsIn | None = None
    health: HealthIn | None = None
    # Часы терминала в момент отправки — сервер сверяет их со своими.
    device_time: datetime | None = None
    instruments: list[InstrumentIn] = Field(default_factory=list, max_length=16)
    current_exam_id: str | None = None
    # Терминал потерял код для QR (например, перезапустился) и просит новый.
    need_pairing: bool = False


@router.post("/heartbeat")
async def heartbeat(body: HeartbeatIn, request: Request, device: DeviceIdentity = Depends(require_device)) -> dict:
    if body.device_time is not None and body.device_time.tzinfo is None:
        raise DomainError("bad_time", "Время терминала должно быть с часовым поясом", 422)
    async with runtime(request).uow() as ctx:
        return await exams.heartbeat(
            ctx,
            device.id,
            sw_version=body.sw_version,
            model=body.model,
            instruments=[i.model_dump(mode="json") for i in body.instruments],
            current_exam_id=body.current_exam_id,
            need_pairing=body.need_pairing,
            sw_checksum=body.sw_checksum,
            conditions=body.conditions.model_dump() if body.conditions else None,
            device_time=body.device_time,
            health=body.health.model_dump() if body.health else None,
        )


@router.get("/commands")
async def commands(
    request: Request,
    after: int | None = None,
    wait: float = 0,
    device: DeviceIdentity = Depends(require_device),
) -> dict:
    """Команды с номером больше after. Сам after подтверждает получение предыдущих."""
    rt = runtime(request)
    if after is not None:
        async with rt.uow() as ctx:
            await ctx.session.execute(
                update(Device).where(Device.id == device.id, Device.cmd_ack < after).values(cmd_ack=after)
            )

    async def fetch() -> list[dict[str, Any]]:
        async with rt.read() as session:
            ack = after
            if ack is None:
                ack = await session.scalar(select(Device.cmd_ack).where(Device.id == device.id)) or 0
            rows = (
                (
                    await session.execute(
                        select(DeviceCommand)
                        .where(DeviceCommand.device_id == device.id, DeviceCommand.id > ack)
                        .order_by(DeviceCommand.id)
                        .limit(50)
                    )
                )
                .scalars()
                .all()
            )
            return [{"id": c.id, "type": c.type, "exam_id": c.exam_id, "payload": c.payload} for c in rows]

    found = await long_poll(
        rt.hub,
        f"device:{device.id}",
        fetch,
        bool,
        min(max(wait, 0.0), rt.settings.longpoll_max_wait_s),
        lambda: rt.recheck_s,
        request.is_disconnected,
    )
    return {"commands": found}


@router.post("/exams/{exam_id}/started", status_code=204)
async def exam_started(exam_id: str, request: Request, device: DeviceIdentity = Depends(require_device)) -> None:
    async with runtime(request).uow() as ctx:
        await exams.device_started(ctx, device.id, exam_id)


class ProgressIn(BaseModel):
    stage: str = Field(max_length=40)
    message: str = Field(default="", max_length=300)
    percent: int | None = Field(default=None, ge=0, le=100)


@router.post("/exams/{exam_id}/steps/{kind}/progress", status_code=204)
async def step_progress(
    exam_id: str, kind: str, body: ProgressIn, request: Request, device: DeviceIdentity = Depends(require_device)
) -> None:
    async with runtime(request).uow() as ctx:
        await exams.step_progress(ctx, device.id, exam_id, kind, body.stage, body.message, body.percent)


class StepFailedIn(BaseModel):
    code: str = Field(default="error", max_length=40)
    message: str = Field(default="", max_length=300)
    # Номер попытки из команды run_step: по нему сервер узнаёт повторную отправку.
    attempt: int | None = Field(default=None, ge=1)


@router.post("/exams/{exam_id}/steps/{kind}/failed", status_code=204)
async def step_failed(
    exam_id: str, kind: str, body: StepFailedIn, request: Request, device: DeviceIdentity = Depends(require_device)
) -> None:
    async with runtime(request).uow() as ctx:
        await exams.step_failed(ctx, device.id, exam_id, kind, body.code, body.message, body.attempt)


class MeasurementIn(BaseModel):
    data: dict[str, Any]
    instrument: InstrumentIn | None = None
    taken_at: datetime | None = None
    attempt: int | None = Field(default=None, ge=1)


@router.post("/exams/{exam_id}/steps/{kind}/measurement", status_code=204)
async def step_measurement(
    exam_id: str, kind: str, body: MeasurementIn, request: Request, device: DeviceIdentity = Depends(require_device)
) -> None:
    taken_at = body.taken_at
    if taken_at is not None and taken_at.tzinfo is None:
        raise DomainError("bad_time", "Время измерения должно быть с часовым поясом", 422)
    async with runtime(request).uow() as ctx:
        await exams.add_measurement(
            ctx,
            device.id,
            exam_id,
            kind,
            body.data,
            body.instrument.model_dump(mode="json") if body.instrument else {},
            taken_at,
            body.attempt,
        )


class FinishedIn(BaseModel):
    video_ok: bool = True


@router.post("/exams/{exam_id}/finished", status_code=204)
async def exam_finished(
    exam_id: str, body: FinishedIn, request: Request, device: DeviceIdentity = Depends(require_device)
) -> None:
    async with runtime(request).uow() as ctx:
        await exams.device_finished(ctx, device.id, exam_id, body.video_ok)


class MaintenanceResultIn(BaseModel):
    ok: bool
    detail: str = Field(default="", max_length=2000)
    # Отчёт о состоянии: сведения о системе и хвост журнала программы. Размер ограничен ниже.
    report: dict[str, Any] | None = None


@router.post("/maintenance/{task_id}/result", status_code=204)
async def maintenance_result(
    task_id: int, body: MaintenanceResultIn, request: Request, device: DeviceIdentity = Depends(require_device)
) -> None:
    """Терминал сообщает, чем кончилось задание на обслуживание."""
    if body.report is not None and len(json.dumps(body.report, ensure_ascii=False)) > 200_000:
        raise DomainError("too_large", "Отчёт слишком большой", 413)
    async with runtime(request).uow() as ctx:
        await exams.maintenance_result(ctx, device.id, task_id, body.ok, body.detail, body.report)


class MediaInitIn(BaseModel):
    kind: Literal["video", "photo"]
    content_type: str = Field(max_length=100)


@router.post("/exams/{exam_id}/media")
async def media_init(
    exam_id: str, body: MediaInitIn, request: Request, device: DeviceIdentity = Depends(require_device)
) -> dict:
    """Шаг 1 загрузки файла: получить адрес, куда его отправить.

    Сейчас адрес ведёт на этот же сервер; с объектным хранилищем здесь будет
    подписанная ссылка прямо в него — терминалу это безразлично.
    """
    async with runtime(request).uow() as ctx:
        media = await exams.media_init(ctx, device.id, exam_id, body.kind, body.content_type)
        return {
            "media_id": media.id,
            "upload": {"method": "PUT", "url": f"/api/device/media/{media.id}/content", "headers": {}},
            "complete_url": f"/api/device/media/{media.id}/complete",
        }


@router.put("/media/{media_id}/content")
async def media_put(media_id: str, request: Request, device: DeviceIdentity = Depends(require_device)) -> dict:
    """Шаг 2: тело запроса — сам файл."""
    rt = runtime(request)
    async with rt.read() as session:
        row = (
            await session.execute(
                select(Media, Exam.device_id).join(Exam, Exam.id == Media.exam_id).where(Media.id == media_id)
            )
        ).first()
    if row is None or row[1] != device.id:
        raise not_found("Файл не найден")
    media: Media = row[0]
    if media.uploaded_at is not None:
        raise DomainError("already_uploaded", "Файл уже загружен")
    try:
        size, sha256 = await rt.storage.write_stream(media.storage_key, request.stream(), rt.settings.max_media_bytes)
    except MediaTooLarge:
        raise DomainError("too_large", "Файл слишком большой", 413) from None
    async with rt.uow() as ctx:
        await exams.media_uploaded(ctx, device.id, media_id, size, sha256)
    return {"size": size, "sha256": sha256}


class MediaCompleteIn(BaseModel):
    sha256: str = Field(min_length=64, max_length=64)


@router.post("/media/{media_id}/complete", status_code=204)
async def media_complete(
    media_id: str, body: MediaCompleteIn, request: Request, device: DeviceIdentity = Depends(require_device)
) -> None:
    """Шаг 3: терминал сообщает хеш файла, сервер сверяет его с полученным."""
    async with runtime(request).uow() as ctx:
        await exams.media_complete(ctx, device.id, media_id, body.sha256)
