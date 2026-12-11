"""Симулятор приставки: как стенд решает, что на экране виден QR-код. QEMU здесь не нужен."""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "tools"), str(ROOT / "tools" / "boxsim")]

import boxsim  # noqa: E402

WIDTH, HEIGHT = 320, 180


def frame(tmp_path: Path, white_share: float) -> float:
    """Чёрный кадр, в котором заданная доля точек белая; возвращает долю, которую насчитал стенд."""
    white = int(WIDTH * HEIGHT * white_share)
    pixels = b"\xff\xff\xff" * white + b"\x00\x00\x00" * (WIDTH * HEIGHT - white)
    ppm = tmp_path / "frame.ppm"
    ppm.write_bytes(b"P6\n%d %d\n255\n" % (WIDTH, HEIGHT) + pixels)
    return boxsim.ppm_to_png(ppm, tmp_path / "frame.png")


def test_dark_screen_and_text_console_are_not_taken_for_qr_page(tmp_path):
    """Порог лежит между консолью с текстом (до 4 % белого) и страницей с QR-кодом (около 16 %).

    С прежним порогом 3 % консоль с сообщениями ядра считалась «светлой страницей».
    """
    assert frame(tmp_path, 0) == 0
    assert frame(tmp_path, 0.04) < boxsim.QR_WHITE
    assert frame(tmp_path, 0.14) > boxsim.QR_WHITE
    assert (tmp_path / "frame.png").read_bytes().startswith(b"\x89PNG")


class FakeVm:
    """Машина, экран которой светлеет на заданном по счёту снимке (или никогда)."""

    class Running:
        @staticmethod
        def poll() -> None:
            return None

    def __init__(self, light_on_shot: int | None) -> None:
        self.proc = self.Running()
        self.light_on_shot = light_on_shot
        self.shots = 0

    def screenshot(self, dest: Path) -> float:
        self.shots += 1
        return 0.15 if self.light_on_shot is not None and self.shots >= self.light_on_shot else 0.0

    def uptime(self) -> float:
        return 100.0 + self.shots


def test_screen_watch_reports_when_qr_page_appeared(tmp_path, monkeypatch):
    # Пауза между снимками в стенде — три секунды; в тесте ждать их незачем.
    vm = FakeVm(light_on_shot=3)
    watch = boxsim.ScreenWatch(vm, tmp_path / "boot.png")
    monkeypatch.setattr(watch.stop, "wait", lambda _seconds: False)
    assert asyncio.run(watch.result(30)) == 103.0
    assert vm.shots == 3  # после первой светлой страницы стенд экран больше не снимает


def test_screen_watch_gives_up_on_dark_screen(tmp_path):
    """Экран остался тёмным: результата нет — на этом прогон симулятора и падает."""
    vm = FakeVm(light_on_shot=None)
    watch = boxsim.ScreenWatch(vm, tmp_path / "boot.png")
    assert asyncio.run(watch.result(1.5)) is None
    assert not watch.thread.is_alive()
