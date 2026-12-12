"""Экран терминала.

Агент держит состояние экрана (что показывать) и отдаёт его локальной
веб-странице, открытой в браузере в режиме киоска. Страница сама ничего не
решает — только рисует: QR-код, текущий шаг осмотра, сообщения.
"""

from __future__ import annotations

import json
import logging
import mimetypes
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import segno

log = logging.getLogger("medosmotr.kiosk")

WEB_DIR = Path(__file__).parent / "kiosk_web"


def qr_svg(url: str) -> str:
    """QR-код как встроенный SVG без жёстких размеров — страница сама растянет его под экран."""
    return segno.make(url, error="m").svg_inline(border=2, omitsize=True)


class Screen:
    """Состояние экрана. Пишет агент (из цикла asyncio), читают потоки веб-сервера."""

    def __init__(self, serial: str) -> None:
        self._cond = threading.Condition()
        self._version = 1
        self._state: dict[str, Any] = {
            "mode": "starting",  # starting | idle | exam | blocked | offline
            "serial": serial,
            "pairing_url": None,
            "qr_svg": None,
            "exam": None,
            "message": "",
            "toast": None,
        }

    def update(self, **changes: Any) -> None:
        with self._cond:
            self._state.update(changes)
            self._version += 1
            self._cond.notify_all()

    def toast(self, text: str, kind: str = "info", seconds: float = 10.0) -> None:
        self.update(toast={"text": text, "kind": kind, "until": time.time() + seconds})

    def get(self, key: str) -> Any:
        with self._cond:
            return self._state.get(key)

    def snapshot(self) -> dict[str, Any]:
        with self._cond:
            return {**self._state, "version": self._version, "now": time.time()}

    def wait(self, version: int, timeout: float) -> dict[str, Any]:
        with self._cond:
            self._cond.wait_for(lambda: self._version != version, timeout=timeout)
            return {**self._state, "version": self._version, "now": time.time()}


class KioskServer:
    def __init__(self, screen: Screen, host: str, port: int) -> None:
        self.screen = screen
        handler = _make_handler(screen)
        self._httpd = ThreadingHTTPServer((host, port), handler)
        self._httpd.daemon_threads = True
        self.port = self._httpd.server_address[1]
        self._thread = threading.Thread(target=self._httpd.serve_forever, name="kiosk-http", daemon=True)

    def start(self) -> None:
        self._thread.start()
        log.info("экран терминала: http://%s:%s/", *self._httpd.server_address[:2])

    def stop(self) -> None:
        self._httpd.shutdown()
        self._httpd.server_close()


def _make_handler(screen: Screen) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt: str, *args: Any) -> None:  # тишина в журнале
            return

        def _send(self, status: int, body: bytes, content_type: str) -> None:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            try:
                self.end_headers()
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                # Браузер закрыл соединение, не дождавшись ответа: экран перезапускают. Это не
                # ошибка программы, и страницы текста о ней в журнале не нужно.
                self.close_connection = True

        def do_GET(self) -> None:  # noqa: N802 — имя задаёт http.server
            url = urlparse(self.path)
            if url.path == "/state":
                query = parse_qs(url.query)
                try:
                    version = int(query.get("v", ["0"])[0])
                    wait = min(max(float(query.get("wait", ["0"])[0]), 0.0), 25.0)
                except ValueError:
                    version, wait = 0, 0.0
                state = screen.wait(version, wait) if wait else screen.snapshot()
                self._send(200, json.dumps(state, ensure_ascii=False).encode(), "application/json; charset=utf-8")
                return
            name = "index.html" if url.path == "/" else url.path.lstrip("/")
            path: Path | None = (WEB_DIR / name).resolve()
            if path is None or WEB_DIR.resolve() not in path.parents or not path.is_file():
                self._send(404, b"not found", "text/plain")
                return
            content_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
            if content_type.startswith("text/") or content_type == "application/javascript":
                content_type += "; charset=utf-8"
            self._send(200, path.read_bytes(), content_type)

    return Handler
