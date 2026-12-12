"""Самоконтроль терминала: неизменность программы и точность часов.

Постановление Правительства № 866 (п. 3 «в») требует автоматического контроля
целостности программного обеспечения изделия. Терминал считает контрольную сумму
собственных файлов и сообщает её серверу, а сервер сверяет её со списком
выпущенных версий.
"""

from __future__ import annotations

import asyncio
import hashlib
from pathlib import Path

from . import sdnotify


def software_checksum(root: Path | None = None) -> str:
    """SHA-256 по всем файлам установленной программы терминала: имена и содержимое, по порядку имён."""
    root = root or Path(__file__).resolve().parent
    digest = hashlib.sha256()
    files = sorted(p for p in root.rglob("*") if p.is_file() and "__pycache__" not in p.parts)
    for path in files:
        name = path.relative_to(root).as_posix().encode()
        data = path.read_bytes()
        for part in (name, data):
            digest.update(len(part).to_bytes(8, "big"))
            digest.update(part)
    return digest.hexdigest()


async def clock_synced() -> bool | None:
    """Синхронизированы ли часы по сети (служба времени systemd). None — узнать не удалось."""
    try:
        proc = await asyncio.create_subprocess_exec(
            "timedatectl",
            "show",
            "-p",
            "NTPSynchronized",
            "--value",
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
            env=sdnotify.child_env(),
        )
    except OSError:
        return None
    try:
        out, _ = await asyncio.wait_for(proc.communicate(), timeout=5)
    except asyncio.TimeoutError:
        proc.kill()
        await proc.wait()
        return None
    return {"yes": True, "no": False}.get(out.decode(errors="replace").strip().lower())
