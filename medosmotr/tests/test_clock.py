"""Часы терминала по серверу (deploy/device/medosmotr-clock).

У платы приставки нет часов с батарейкой. Если служба точного времени в сети не отвечает,
терминал после включения отстаёт от сервера, и сервер осмотры ему не даёт. Сценарий берёт
время у своего сервера. Здесь проверяется, когда он переводит часы, а когда не трогает.
Сами часы компьютера в тестах не меняются: перевод подменён записью в список.
"""

from __future__ import annotations

import os
import shutil
import ssl
import subprocess
import threading
import time
import urllib.error
from email.utils import formatdate
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader
from pathlib import Path

import pytest

DEVICE = Path(__file__).resolve().parents[1] / "deploy" / "device"
SCRIPT = DEVICE / "medosmotr-clock"


@pytest.fixture
def clock(monkeypatch):
    loader = SourceFileLoader("medosmotr_clock", str(SCRIPT))
    spec = spec_from_loader("medosmotr_clock", loader)
    module = module_from_spec(spec)
    loader.exec_module(module)
    module.moved = []
    monkeypatch.setattr(module, "set_clock", module.moved.append)
    monkeypatch.setattr(module, "ntp_synchronized", lambda: False)
    return module


@pytest.fixture
def server():
    """Сервер, который отвечает на любой запрос и ставит в заголовок Date «своё» время."""

    class Handler(BaseHTTPRequestHandler):
        offset_s = 0.0
        status = 200
        paths: list[str] = []

        def do_GET(self):  # noqa: N802 — имя задано http.server
            Handler.paths.append(self.path)
            self.send_response_only(Handler.status)
            self.send_header("Date", formatdate(time.time() + Handler.offset_s, usegmt=True))
            self.send_header("Content-Length", "2")
            self.end_headers()
            self.wfile.write(b"{}")

        def log_message(self, *args):
            pass

    httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    Handler.url = f"http://127.0.0.1:{httpd.server_address[1]}"
    try:
        yield Handler
    finally:
        httpd.shutdown()
        httpd.server_close()


def cert_error(code: int) -> urllib.error.URLError:
    reason = ssl.SSLCertVerificationError(1, "certificate verify failed")
    reason.verify_code = code
    return urllib.error.URLError(reason)


def test_kernel_answers_whether_clock_is_synchronised():
    """Признак «часы сверены» читается у ядра напрямую, без запуска timedatectl."""
    loader = SourceFileLoader("medosmotr_clock_real", str(SCRIPT))
    module = module_from_spec(spec_from_loader("medosmotr_clock_real", loader))
    loader.exec_module(module)
    assert module.ntp_synchronized() in (True, False)


def test_ntp_synced_clock_is_left_alone(clock, server, monkeypatch):
    server.offset_s = 600
    monkeypatch.setattr(clock, "ntp_synchronized", lambda: True)
    code, message = clock.sync(server.url, wait_s=0.2)
    assert code == 0 and "службой времени" in message
    assert clock.moved == [] and server.paths == []


def test_clock_behind_is_set_from_server(clock, server):
    """Главный случай: приставка была выключена, служба времени молчит."""
    server.offset_s = 600
    code, message = clock.sync(server.url, wait_s=0.2)
    assert code == 0 and "выставлены по серверу" in message
    assert len(clock.moved) == 1
    assert abs(clock.moved[0] - (time.time() + 600)) < 3
    assert server.paths == ["/api/health"]


def test_small_difference_is_not_touched(clock, server):
    server.offset_s = 2
    code, message = clock.sync(server.url, wait_s=0.2)
    assert code == 0 and "совпадают" in message
    assert clock.moved == []


def test_error_response_still_carries_time(clock, server):
    server.offset_s, server.status = -900, 503
    code, _ = clock.sync(server.url, wait_s=0.2)
    assert code == 0
    assert abs(clock.moved[0] - (time.time() - 900)) < 3


def test_silent_server_is_reported_and_clock_untouched(clock):
    code, message = clock.sync("http://127.0.0.1:9", wait_s=0.3)
    assert code == 1 and "не удалось" in message
    assert clock.moved == []


def test_server_that_comes_up_later_is_waited_for(clock, server, monkeypatch):
    """Сеть после включения поднимается не сразу: первые запросы не проходят."""
    server.offset_s = 300
    real, calls = clock.fetch_time, []

    def flaky(url, verify=True):
        calls.append(url)
        if len(calls) < 2:
            raise urllib.error.URLError("сеть ещё не поднялась")
        return real(url, verify)

    monkeypatch.setattr(clock, "fetch_time", flaky)
    monkeypatch.setattr(clock.time, "sleep", lambda _s: None)
    code, _ = clock.sync(server.url, wait_s=5)
    assert code == 0 and len(calls) == 2 and len(clock.moved) == 1


def test_certificate_not_yet_valid_goes_through_second_checked_request(clock, monkeypatch):
    """Терминал был выключен, сертификат сервера за это время перевыпустили."""
    now = time.time()
    calls = []

    def fetch(url, verify=True):
        calls.append(verify)
        if verify and len(clock.moved) == 0:
            raise cert_error(clock.CERT_NOT_YET_VALID)  # часы ещё старые — сертификат «из будущего»
        return now + (86400 if not verify else 86401)

    monkeypatch.setattr(clock, "fetch_time", fetch)
    code, message = clock.sync("https://server.example", wait_s=0.2)
    assert code == 0 and "проверен вторым запросом" in message
    assert calls == [True, False, True]
    # Сначала на пробу — по непроверенному ответу, итог — из проверенного.
    assert clock.moved == [now + 86400, now + 86401]


def test_unverified_time_is_rolled_back_when_check_still_fails(clock, monkeypatch):
    """Подставной сервер назвал своё время, но настоящего сертификата у него нет."""
    now = time.time()

    def fetch(url, verify=True):
        if verify:
            raise cert_error(clock.CERT_NOT_YET_VALID)
        return now + 86400

    monkeypatch.setattr(clock, "fetch_time", fetch)
    code, message = clock.sync("https://server.example", wait_s=0.2)
    assert code == 1 and "не удалось" in message
    assert len(clock.moved) == 2
    assert clock.moved[0] == now + 86400
    assert abs(clock.moved[1] - now) < 3  # часы возвращены


def test_unverified_time_never_moves_clock_back(clock, monkeypatch):
    now = time.time()

    def fetch(url, verify=True):
        if verify:
            raise cert_error(clock.CERT_NOT_YET_VALID)
        return now - 86400

    monkeypatch.setattr(clock, "fetch_time", fetch)
    code, _ = clock.sync("https://server.example", wait_s=0.2)
    assert code == 1 and clock.moved == []


def test_other_certificate_errors_do_not_use_unverified_time(clock, monkeypatch):
    """Чужой или просроченный сертификат — не повод верить непроверенному ответу."""
    asked = []

    def fetch(url, verify=True):
        asked.append(verify)
        raise cert_error(10 if len(asked) % 2 else 18)  # просрочен, самоподписанный

    monkeypatch.setattr(clock, "fetch_time", fetch)
    monkeypatch.setattr(clock.time, "sleep", lambda _s: None)
    code, _ = clock.sync("https://server.example", wait_s=0.05)
    assert code == 1 and clock.moved == []
    assert False not in asked


def test_server_address_is_read_from_settings(clock, tmp_path):
    assert clock.server_url(DEVICE / "device.example.toml") == "https://medosmotr.example.ru"
    config = tmp_path / "device.toml"
    config.write_text(
        '[kiosk]\nurl = "http://not-this"\n\n[server]\nserial = "T-1"\nurl = \'http://10.0.2.2:8000/\'  # стенд\n',
        encoding="utf-8",
    )
    assert clock.server_url(config) == "http://10.0.2.2:8000"
    assert clock.server_url(tmp_path / "нет-такого.toml") == ""


def test_main_without_settings_does_nothing(clock, tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(clock, "CONFIG", tmp_path / "device.toml")
    assert clock.main() == 0
    assert "нет адреса сервера" in capsys.readouterr().out
    assert clock.moved == []


def test_units_start_clock_before_agent_and_installer_enables_them():
    service = (DEVICE / "medosmotr-clock.service").read_text(encoding="utf-8")
    assert "Before=medosmotr-device.service" in service
    assert "ExecStart=/usr/local/sbin/medosmotr-clock" in service
    assert "CapabilityBoundingSet=CAP_SYS_TIME" in service
    agent = (DEVICE / "medosmotr-device.service").read_text(encoding="utf-8")
    after = next(line for line in agent.splitlines() if line.startswith("After="))
    assert "medosmotr-clock.service" in after
    # Только порядок: с Wants= служба часов выполнялась бы заново при каждом перезапуске программы.
    assert "medosmotr-clock" not in "".join(
        line for line in agent.splitlines() if line.startswith(("Wants=", "Requires="))
    )
    install = (DEVICE / "install.sh").read_text(encoding="utf-8")
    assert '"$HERE/medosmotr-clock" /usr/local/sbin/medosmotr-clock' in install
    assert "medosmotr-clock.service medosmotr-clock.timer" in install


def test_installer_starts_clock_timer_only_with_filled_settings(tmp_path):
    """Пока в настройках образец, сверка часов не запускается: служба стучалась бы по адресу из образца.

    При установке с карты настройки вписываются уже после install.sh, и запуск таймера в нём
    давал на экране установки красную строку «FAILED … часы по серверу».
    """
    install = (DEVICE / "install.sh").read_text(encoding="utf-8")
    start = install.index('if cmp -s "$HERE/device.example.toml" /etc/medosmotr/device.toml; then')
    block = install[start : install.index("\nfi\n", start) + 4]
    commands = [line for line in install.replace(block, "").splitlines() if not line.lstrip().startswith(("echo", "#"))]
    assert not any("medosmotr-clock.timer" in line and "systemctl start" in line for line in commands)

    fake_bin = tmp_path / "bin"
    fake_bin.mkdir()
    calls = tmp_path / "calls"
    systemctl = fake_bin / "systemctl"
    systemctl.write_text(f'#!/bin/sh\necho "$*" >> "{calls}"\n')
    systemctl.chmod(0o755)
    config = tmp_path / "device.toml"
    script = block.replace("/etc/medosmotr/device.toml", str(config))
    env = {**os.environ, "PATH": f"{fake_bin}:{os.environ['PATH']}", "HERE": str(DEVICE)}

    shutil.copy(DEVICE / "device.example.toml", config)
    done = subprocess.run(["bash", "-euc", script], env=env, capture_output=True, text=True, check=True)  # noqa: S603, S607
    assert not calls.exists()
    assert "сверка часов по серверу начнётся" in done.stdout

    config.write_text(config.read_text(encoding="utf-8").replace("medosmotr.example.ru", "medosmotr.test"), "utf-8")
    subprocess.run(["bash", "-euc", script], env=env, check=True)  # noqa: S603, S607
    assert calls.read_text(encoding="utf-8").splitlines() == ["start medosmotr-clock.timer"]
