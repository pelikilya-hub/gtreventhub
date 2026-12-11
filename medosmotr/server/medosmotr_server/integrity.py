"""Сверка данных: то, что лежит в базе и на диске, сходится само с собой.

Запись осмотра делается по частям — шаги, измерения, файлы, заключение, — и каждая часть
попадает в базу своей транзакцией. Сама база гарантирует целостность отдельной записи, но не
отвечает на вопросы «все ли измерения на месте», «тот ли файл лежит на диске, что был подписан»,
«не поменял ли кто-то результат после подписи». На них отвечает эта проверка:

    medosmotr-server verify            # быстрая: записи и наличие файлов
    medosmotr-server verify --deep     # ещё и пересчитать хеш каждого файла
    medosmotr-server verify --days 2   # только осмотры за последние двое суток

Ничего не исправляет и не меняет — только читает и сообщает. Код возврата 1, если что-то
не сошлось: команду удобно ставить в расписание и на проверку резервной копии.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import func, select

from . import conclusion
from .db import Runtime
from .models import Exam, ExamStep, Measurement, Media, utcnow

# Состояния, в которых измерения уже обязаны быть собраны полностью.
_SUBMITTED = ("finishing", "awaiting_medic", "in_review", "completed")
_STATES = ("in_progress", "paused", *_SUBMITTED, "cancelled", "expired")
_BATCH = 500


@dataclass
class Report:
    checked: dict[str, int] = field(
        default_factory=lambda: {"exams": 0, "completed": 0, "measurements": 0, "files": 0, "files_hashed": 0}
    )
    problems: list[dict[str, str]] = field(default_factory=list)
    # Файлы в хранилище, о которых база не знает. Это не потеря данных, а мусор — отдельным списком.
    stray_files: list[str] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return not self.problems

    def add(self, exam_id: str, code: str, message: str) -> None:
        self.problems.append({"exam_id": exam_id, "code": code, "message": message})

    def as_dict(self) -> dict[str, Any]:
        return {"ok": self.ok, "checked": self.checked, "problems": self.problems, "stray_files": self.stray_files}


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        while chunk := fh.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def _check_steps(report: Report, exam: Exam, steps: list[ExamStep], measurements: list[Measurement]) -> None:
    by_kind: dict[str, list[Measurement]] = {}
    for item in measurements:
        by_kind.setdefault(item.kind, []).append(item)
    for kind, items in by_kind.items():
        attempts = [m.attempt for m in items]
        if len(set(attempts)) != len(attempts):
            report.add(exam.id, "duplicate_measurement", f"{kind}: одна попытка записана дважды")
    if exam.state not in _SUBMITTED:
        return
    if not steps:
        report.add(exam.id, "no_steps", "осмотр передан медработнику без единого измерения")
    for step in steps:
        items = by_kind.get(step.kind, [])
        if step.status != "done":
            report.add(exam.id, "step_not_done", f"{step.kind}: осмотр передан, а измерение не закончено")
            continue
        if not items:
            report.add(exam.id, "measurement_missing", f"{step.kind}: измерение отмечено выполненным, записи нет")
            continue
        if len(items) != step.attempts - step.failures:
            report.add(
                exam.id,
                "measurement_count",
                f"{step.kind}: записей {len(items)}, а удачных попыток {step.attempts - step.failures}",
            )
        # Пропущено повторное измерение — по Порядку учитывается первый результат, иначе последний.
        expected = items[0].data if step.repeat_missed else items[-1].data
        if (exam.results or {}).get(step.kind) != expected:
            report.add(exam.id, "result_mismatch", f"{step.kind}: итог в осмотре расходится с записью измерения")


def _check_conclusion(
    report: Report, exam: Exam, measurements: list[Measurement], media: list[Media], secret_key: str
) -> None:
    missing = [
        name
        for name in ("decision", "conclusion_no", "decided_at", "medic_id", "signed_payload", "signed_hash")
        if getattr(exam, name) is None
    ]
    if missing or not exam.signature:
        report.add(
            exam.id, "conclusion_incomplete", "в завершённом осмотре нет: " + ", ".join([*missing, "signature"][:6])
        )
        return
    assert exam.signed_payload is not None
    if conclusion.sha256_hex(exam.signed_payload) != exam.signed_hash:
        report.add(exam.id, "payload_hash", "текст заключения не соответствует своему хешу — он изменён после подписи")
        return
    if exam.signature_format == "dev-hmac" and not conclusion.dev_verify(
        secret_key, exam.signed_payload, exam.signature
    ):
        report.add(exam.id, "signature", "подпись-заглушка не сходится с текстом заключения")
    if exam.examinee_ack_hash is not None and exam.examinee_ack_hash != exam.signed_hash:
        report.add(exam.id, "ack_hash", "работник подтвердил ознакомление с другим текстом заключения")
    try:
        payload = json.loads(exam.signed_payload)
        signed_decision = payload["decision"]
        signed_measurements = payload["measurements"]
        signed_media = payload["media"]
    except (ValueError, KeyError, TypeError):
        report.add(exam.id, "payload_format", "текст заключения не разбирается")
        return
    if payload.get("exam", {}).get("id") != exam.id:
        report.add(exam.id, "payload_exam", "заключение выписано на другой осмотр")
    if signed_decision.get("result") != exam.decision or payload.get("conclusion_no") != exam.conclusion_no:
        report.add(exam.id, "decision_mismatch", "решение в осмотре расходится с подписанным заключением")
    now = [
        {"kind": m.kind, "attempt": m.attempt, "data": m.data, "taken_at": m.taken_at.isoformat()} for m in measurements
    ]
    signed = [
        {"kind": m.get("kind"), "attempt": m.get("attempt"), "data": m.get("data"), "taken_at": m.get("taken_at")}
        for m in signed_measurements
    ]
    if now != signed:
        report.add(exam.id, "measurements_changed", "измерения в базе расходятся с теми, что подписал медработник")
    known = {m.id: m for m in media}
    for item in signed_media:
        row = known.get(item.get("id"))
        if row is None or row.sha256 != item.get("sha256") or row.size != item.get("size"):
            report.add(exam.id, "media_changed", f"файл {item.get('id')} расходится с подписанным заключением")


def _check_files(report: Report, rt: Runtime, exam_id: str, media: list[Media], deep: bool) -> None:
    for row in media:
        path = rt.storage.local_path(row.storage_key) if row.storage_key else None
        if row.deleted_at is not None:
            if path is not None:
                report.add(exam_id, "media_not_purged", f"файл {row.id} числится удалённым, но лежит на диске")
            continue
        if row.uploaded_at is None:
            continue  # загрузка не была подтверждена — такого файла для системы нет
        report.checked["files"] += 1
        if path is None:
            report.add(exam_id, "media_missing", f"файл {row.id} ({row.kind}) есть в базе, но не найден на диске")
            continue
        if path.stat().st_size != row.size:
            report.add(exam_id, "media_size", f"файл {row.id}: на диске {path.stat().st_size} байт, в базе {row.size}")
            continue
        if deep:
            report.checked["files_hashed"] += 1
            if _sha256_file(path) != row.sha256:
                report.add(exam_id, "media_hash", f"файл {row.id} повреждён: хеш не совпадает с записанным")


async def verify(rt: Runtime, *, deep: bool = False, since: datetime | None = None) -> Report:
    """Пройти по осмотрам и сверить записи между собой и с файлами. deep — пересчитать хеши файлов."""
    report = Report()
    secret_key = rt.settings.secret_key
    last_seen: tuple[datetime, str] | None = None
    async with rt.read() as session:
        while True:
            query = select(Exam).order_by(Exam.created_at, Exam.id).limit(_BATCH)
            if since is not None:
                query = query.where(Exam.created_at >= since)
            if last_seen is not None:
                query = query.where(
                    (Exam.created_at > last_seen[0]) | ((Exam.created_at == last_seen[0]) & (Exam.id > last_seen[1]))
                )
            exams = (await session.execute(query)).scalars().all()
            if not exams:
                break
            last_seen = (exams[-1].created_at, exams[-1].id)
            ids = [exam.id for exam in exams]
            steps: dict[str, list[ExamStep]] = {}
            for step in (
                await session.execute(select(ExamStep).where(ExamStep.exam_id.in_(ids)).order_by(ExamStep.position))
            ).scalars():
                steps.setdefault(step.exam_id, []).append(step)
            measurements: dict[str, list[Measurement]] = {}
            for item in (
                await session.execute(select(Measurement).where(Measurement.exam_id.in_(ids)).order_by(Measurement.id))
            ).scalars():
                measurements.setdefault(item.exam_id, []).append(item)
            media: dict[str, list[Media]] = {}
            for row in (
                await session.execute(select(Media).where(Media.exam_id.in_(ids)).order_by(Media.created_at))
            ).scalars():
                media.setdefault(row.exam_id, []).append(row)

            for exam in exams:
                report.checked["exams"] += 1
                report.checked["measurements"] += len(measurements.get(exam.id, []))
                if exam.state not in _STATES:
                    report.add(exam.id, "unknown_state", f"неизвестное состояние «{exam.state}»")
                    continue
                _check_steps(report, exam, steps.get(exam.id, []), measurements.get(exam.id, []))
                uploaded = [m for m in media.get(exam.id, []) if m.uploaded_at is not None]
                if exam.state == "completed":
                    report.checked["completed"] += 1
                    _check_conclusion(report, exam, measurements.get(exam.id, []), uploaded, secret_key)
                # Файлы читаются с диска — не в цикле событий, чтобы не задерживать остальное.
                await asyncio.to_thread(_check_files, report, rt, exam.id, media.get(exam.id, []), deep)

        # Один терминал — один осмотр: двух идущих осмотров на одном терминале быть не может.
        doubled = (
            await session.execute(
                select(Exam.device_id, func.count())
                .where(Exam.state == "in_progress")
                .group_by(Exam.device_id)
                .having(func.count() > 1)
            )
        ).all()
        for device_id, count in doubled:
            report.add("", "device_double_exam", f"на терминале {device_id} одновременно идёт {count} осмотра")

        if deep and since is None:
            known_keys = set((await session.execute(select(Media.storage_key))).scalars())
            report.stray_files = await asyncio.to_thread(_stray_files, Path(rt.settings.media_dir), known_keys)
    return report


def _stray_files(root: Path, known_keys: set[str]) -> list[str]:
    """Файлы осмотров на диске, которых нет в базе (обрывки прерванных загрузок и т. п.)."""
    base = root.resolve() / "exams"
    if not base.is_dir():
        return []
    found = []
    for path in sorted(base.rglob("*")):
        if path.is_file() and path.relative_to(root.resolve()).as_posix() not in known_keys:
            found.append(path.relative_to(root.resolve()).as_posix())
    return found


def since_days(days: int | None) -> datetime | None:
    return None if days is None else utcnow() - timedelta(days=days)


def render(report: Report, limit: int = 50) -> str:
    """Отчёт для человека."""
    checked = report.checked
    lines = [
        f"Осмотров проверено: {checked['exams']} (из них завершённых с заключением: {checked['completed']})",
        f"Записей измерений: {checked['measurements']}",
        f"Файлов на диске сверено: {checked['files']}"
        + (f", хеш пересчитан у {checked['files_hashed']}" if checked["files_hashed"] else ""),
    ]
    if report.stray_files:
        lines.append(
            f"Файлов, о которых база не знает: {len(report.stray_files)} (первые: {', '.join(report.stray_files[:5])})"
        )
    if report.ok:
        lines.append("Расхождений нет.")
    else:
        lines.append(f"РАСХОЖДЕНИЙ: {len(report.problems)}")
        for problem in report.problems[:limit]:
            lines.append(f"  [{problem['code']}] {problem['exam_id'] or '—'}: {problem['message']}")
        if len(report.problems) > limit:
            lines.append(f"  … и ещё {len(report.problems) - limit}")
    return "\n".join(lines)
