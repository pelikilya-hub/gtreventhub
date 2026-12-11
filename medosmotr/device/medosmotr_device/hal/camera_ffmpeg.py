"""Запись осмотра с USB-камеры через ffmpeg.

Подходит любая камера стандарта UVC (/dev/video0). ffmpeg пишет два выхода
сразу: видеофайл и обновляемый раз в секунду кадр JPEG — из него берётся фото
для сверки личности, потому что открыть камеру второй раз во время записи нельзя.

Настройки:

    [camera]
    driver = "ffmpeg"
    source = "/dev/video0"     # "test" — тестовая картинка без камеры,
                               # "file:/путь/ролик.webm" — ролик из файла по кругу (стенд, показ)
    size = "1280x720"
    fps = 15
    input_format = "mjpeg"     # камера отдаёт MJPEG, плата его перекодирует
    encoder = "libx264"        # программное; аппаратного под Linux у приставок на Amlogic нет
"""

from __future__ import annotations

import asyncio
import functools
import logging
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any

from .base import Camera

log = logging.getLogger("medosmotr.camera")

# Запись длиннее получаса — явная ошибка: останавливаем, чтобы не забить диск.
MAX_RECORD_SECONDS = 1800


@functools.lru_cache(maxsize=1)
def leash() -> tuple[str, ...]:
    """Обёртка для запуска ffmpeg: он завершится вместе с программой терминала.

    Если программу убили (сбой, сторож зависаний), её ffmpeg остался бы работать сам по себе и
    держал бы камеру: после перезапуска запись следующего осмотра не началась бы. setpriv из
    util-linux (есть в любой Ubuntu) просит ядро завершить ffmpeg, как только не станет родителя.
    Там, где setpriv нет или он этого не умеет, ffmpeg запускается как раньше — тогда за
    осиротевшими процессами следит только systemd (KillMode=control-group в файле службы).
    """
    tool = shutil.which("setpriv")
    if tool is None:
        return ()
    try:
        probe = subprocess.run(  # noqa: S603 — свой набор аргументов, без оболочки
            [tool, "--pdeathsig", "KILL", "true"], capture_output=True, timeout=5, check=False
        )
    except (OSError, subprocess.SubprocessError):
        return ()
    return (tool, "--pdeathsig", "KILL") if probe.returncode == 0 else ()


class FfmpegCamera(Camera):
    def __init__(self, cfg: dict[str, Any]) -> None:
        super().__init__(cfg)
        self.ffmpeg = str(cfg.get("ffmpeg", "ffmpeg"))
        self.source = str(cfg.get("source", "/dev/video0"))
        self.size = str(cfg.get("size", "1280x720"))
        self.fps = int(cfg.get("fps", 15))
        self.input_format = str(cfg.get("input_format", "mjpeg"))
        self.encoder = str(cfg.get("encoder", "libx264"))
        default_args = ["-preset", "veryfast", "-crf", "28"] if self.encoder == "libx264" else ["-b:v", "1M"]
        self.encoder_args = [str(a) for a in cfg.get("encoder_args", default_args)]
        # Тестовая картинка и ролик из файла — не камера. Терминал честно называет себя эмулятором,
        # и вне режима разработки сервер не даст такому терминалу принимать осмотры.
        self.replay = self.source[len("file:") :] if self.source.startswith("file:") else None
        self.simulated = self.source == "test" or self.replay is not None
        self._proc: asyncio.subprocess.Process | None = None
        self._workdir: Path | None = None

    def describe(self) -> dict[str, Any]:
        info = super().describe()
        if self.simulated:
            info["driver"] = "sim"
        return info

    def _input_args(self) -> list[str]:
        if self.source == "test":
            return ["-re", "-f", "lavfi", "-i", f"testsrc2=size={self.size}:rate={self.fps}"]
        if self.replay is not None:
            return ["-re", "-stream_loop", "-1", "-i", self.replay]
        return [
            "-f", "v4l2",
            "-input_format", self.input_format,
            "-video_size", self.size,
            "-framerate", str(self.fps),
            "-i", self.source,
        ]  # fmt: skip

    def command(self, raw: Path, snap: Path) -> list[str]:
        return [
            self.ffmpeg, "-hide_banner", "-loglevel", "error", "-y",
            *self._input_args(),
            "-t", str(MAX_RECORD_SECONDS),
            # Выход 1: видео. Фрагментированный MP4 остаётся читаемым, даже если питание пропадёт посреди записи.
            "-map", "0:v", "-an", "-c:v", self.encoder, *self.encoder_args,
            "-pix_fmt", "yuv420p", "-g", str(self.fps * 2),
            "-movflags", "+frag_keyframe+empty_moov+default_base_moof", "-f", "mp4", str(raw),
            # Выход 2: свежий кадр раз в секунду.
            "-map", "0:v", "-vf", "fps=1", "-q:v", "5", "-update", "1", "-atomic_writing", "1",
            "-f", "image2", str(snap),
        ]  # fmt: skip

    async def check(self) -> tuple[bool, str]:
        if shutil.which(self.ffmpeg) is None:
            return False, "не установлен ffmpeg"
        if self.replay is not None:
            return (True, "") if os.path.isfile(self.replay) else (False, f"ролик {self.replay} не найден")
        if self.source != "test" and not os.path.exists(self.source):
            return False, f"камера {self.source} не найдена"
        return True, ""

    async def start(self, workdir: Path) -> None:
        if self._proc is not None:
            await self.stop()
        workdir.mkdir(parents=True, exist_ok=True)
        self._workdir = workdir
        cmd = self.command(workdir / "record.frag.mp4", workdir / "snap.jpg")
        self._proc = await asyncio.create_subprocess_exec(
            *leash(),
            *cmd,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.PIPE,
        )
        await asyncio.sleep(0.3)
        if self._proc.returncode is not None:
            stderr = (await self._proc.stderr.read()).decode(errors="replace") if self._proc.stderr else ""
            self._proc = None
            raise RuntimeError(f"ffmpeg не запустился: {stderr.strip()[:300]}")

    async def snapshot(self) -> bytes | None:
        if self._workdir is None:
            return None
        snap = self._workdir / "snap.jpg"
        for _ in range(50):  # первый кадр появляется через секунду-другую
            if snap.exists() and snap.stat().st_size > 0:
                return snap.read_bytes()
            if self._proc is None or self._proc.returncode is not None:
                break
            await asyncio.sleep(0.1)
        return None

    async def stop(self) -> Path | None:
        proc, workdir = self._proc, self._workdir
        self._proc = None
        if proc is None or workdir is None:
            return None
        if proc.returncode is None:
            try:
                # «q» — штатная остановка ffmpeg: он дописывает файл и выходит.
                assert proc.stdin is not None
                proc.stdin.write(b"q")
                await proc.stdin.drain()
                proc.stdin.close()
            except (BrokenPipeError, ConnectionResetError):
                pass
            try:
                await asyncio.wait_for(proc.wait(), timeout=8)
            except asyncio.TimeoutError:
                proc.terminate()
                try:
                    await asyncio.wait_for(proc.wait(), timeout=3)
                except asyncio.TimeoutError:
                    proc.kill()
                    await proc.wait()
        raw = workdir / "record.frag.mp4"
        if not raw.exists() or raw.stat().st_size < 1024:
            stderr = (await proc.stderr.read()).decode(errors="replace") if proc.stderr else ""
            log.error("запись не получилась: %s", stderr.strip()[:300])
            return None
        final = workdir / "video.mp4"
        # Пересборка без перекодирования: индекс переезжает в начало файла, и видео в браузере перематывается сразу.
        remux = await asyncio.create_subprocess_exec(
            *leash(), self.ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i", str(raw),
            "-c", "copy", "-movflags", "+faststart", str(final),
            stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL,
        )  # fmt: skip
        if await remux.wait() == 0 and final.exists() and final.stat().st_size > 0:
            raw.unlink(missing_ok=True)
        else:
            final.unlink(missing_ok=True)
            raw.rename(final)
        return final


class NoCamera(Camera):
    """Камеры нет. Осмотр дойдёт до медработника с пометкой «нет видео» — допустить по нему нельзя."""

    async def check(self) -> tuple[bool, str]:
        return True, "камера отключена в настройках"

    async def start(self, workdir: Path) -> None:
        return None

    async def snapshot(self) -> bytes | None:
        return None

    async def stop(self) -> Path | None:
        return None
