"""Очередь отправки файлов на диске.

Видео осмотра нельзя потерять из-за того, что в момент отправки пропала связь
или терминал перезагрузили. Поэтому файл сначала кладётся в очередь на диске,
а отправляется фоном, с повторами. Терминал при этом уже свободен для
следующего человека.
"""

from __future__ import annotations

import asyncio
import json
import logging
import shutil
import time
import uuid
from pathlib import Path
from typing import Any

import httpx

from .api import ApiError, ServerApi

log = logging.getLogger("medosmotr.spool")

MAX_AGE_S = 7 * 24 * 3600


class Spool:
    def __init__(self, root: Path, api: ServerApi) -> None:
        self.jobs_dir = root / "jobs"
        self.files_dir = root / "files"
        self.jobs_dir.mkdir(parents=True, exist_ok=True)
        self.files_dir.mkdir(parents=True, exist_ok=True)
        self.api = api
        self._wake = asyncio.Event()

    def add(self, exam_id: str, kind: str, content_type: str, source: Path) -> None:
        """Забрать файл в очередь (файл переносится, а не копируется)."""
        job_id = f"{time.time_ns():020d}-{uuid.uuid4().hex[:8]}"
        target = self.files_dir / f"{job_id}{source.suffix}"
        shutil.move(str(source), target)
        job = {
            "id": job_id,
            "exam_id": exam_id,
            "kind": kind,
            "content_type": content_type,
            "file": target.name,
            "created": time.time(),
        }
        tmp = self.jobs_dir / f"{job_id}.tmp"
        tmp.write_text(json.dumps(job))
        tmp.rename(self.jobs_dir / f"{job_id}.json")  # задание появляется целиком или никак
        self._wake.set()

    def pending(self) -> list[dict[str, Any]]:
        jobs = []
        for path in sorted(self.jobs_dir.glob("*.json")):
            try:
                jobs.append(json.loads(path.read_text()))
            except (OSError, ValueError):
                log.warning("битое задание %s — удаляю", path.name)
                path.unlink(missing_ok=True)
        return jobs

    def _drop(self, job: dict[str, Any]) -> None:
        (self.files_dir / job["file"]).unlink(missing_ok=True)
        (self.jobs_dir / f"{job['id']}.json").unlink(missing_ok=True)

    async def flush(self) -> bool:
        """Отправить всё, что есть. True — очередь пуста, False — связь подвела, нужно повторить."""
        for job in self.pending():
            path = self.files_dir / job["file"]
            if not path.exists() or time.time() - job["created"] > MAX_AGE_S:
                log.warning("задание %s устарело или файл пропал — удаляю", job["id"])
                self._drop(job)
                continue
            try:
                await self.api.upload(job["exam_id"], job["kind"], job["content_type"], path)
            except ApiError as exc:
                if exc.final:
                    # Например, осмотр отменён: серверу этот файл не нужен.
                    log.info("сервер не принял %s (%s) — удаляю", job["kind"], exc.code)
                    self._drop(job)
                    continue
                log.warning("сервер временно недоступен: %s", exc)
                return False
            except (httpx.HTTPError, OSError) as exc:
                log.warning("не удалось отправить %s: %s", job["kind"], exc)
                return False
            log.info("отправлено: %s осмотра %s", job["kind"], job["exam_id"])
            self._drop(job)
        return True

    async def run(self) -> None:
        delay = 5.0
        while True:
            self._wake.clear()
            if await self.flush():
                delay = 5.0
                await self._wake.wait()
            else:
                try:
                    await asyncio.wait_for(self._wake.wait(), timeout=delay)
                except asyncio.TimeoutError:
                    pass
                delay = min(delay * 2, 60.0)
