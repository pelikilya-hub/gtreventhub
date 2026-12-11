"""Окно браузера на экране терминала (deploy/device/kiosk-view.py): что оно показывает, пока программа не ответила.

GTK и WebKit здесь подменены: проверяется только порядок действий окна. Как надпись выглядит
на экране, проверяет модель приставки (tools/boxsim).
"""

from __future__ import annotations

import importlib.util
import socket
import sys
import types
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "deploy" / "device" / "kiosk-view.py"
STARTED, FINISHED = "started", "finished"


class Widget:
    """Подмена любого виджета GTK: помнит вложенные виджеты, текст, стили, перерисовки и то, спрятан ли он."""

    def __init__(self, label: str = "", **_options: object) -> None:
        self.label = label
        self.children: list[Widget] = []
        self.classes: list[str] = []
        self.hidden = False
        self.redraws = 0
        self.handlers: dict[str, object] = {}
        self.pages: list[str] = []

    def add(self, child: Widget) -> None:
        self.children.append(child)

    add_overlay = add

    def get_style_context(self) -> types.SimpleNamespace:
        return types.SimpleNamespace(add_class=self.classes.append)

    def get_settings(self) -> Widget:
        return self

    def connect(self, signal: str, handler: object) -> None:
        self.handlers[signal] = handler

    def hide(self) -> None:
        self.hidden = True

    def get_visible(self) -> bool:
        return not self.hidden

    def queue_draw(self) -> None:
        self.redraws += 1

    def load_uri(self, uri: str) -> None:
        self.pages.append(uri)

    def texts(self) -> list[str]:
        return [self.label, *(text for child in self.children for text in child.texts())]

    def __getattr__(self, _name: str) -> object:
        return lambda *_args: None


@pytest.fixture
def window(monkeypatch):
    """Запускает kiosk-view.py с подменёнными GTK и WebKit; возвращает запуск, браузер и таймеры.

    Запуск возвращает окно и надпись, лежащую поверх браузера.
    """
    view, timers, windows, overlays = Widget(), [], [], []

    def remembered(store: list[Widget]) -> object:
        def make(**options: object) -> Widget:
            store.append(Widget(**options))
            return store[-1]

        return make

    repository = types.ModuleType("gi.repository")
    repository.Gdk = types.SimpleNamespace(
        RGBA=lambda: types.SimpleNamespace(parse=lambda _colour: True),
        Display=types.SimpleNamespace(get_default=lambda: None),
        Screen=types.SimpleNamespace(get_default=lambda: None),
    )
    repository.GLib = types.SimpleNamespace(timeout_add_seconds=lambda _seconds, call: timers.append(call))
    repository.Gtk = types.SimpleNamespace(
        Window=remembered(windows),
        EventBox=Widget,
        Box=Widget,
        Label=Widget,
        Overlay=remembered(overlays),
        CssProvider=Widget,
        StyleContext=types.SimpleNamespace(add_provider_for_screen=lambda *_args: None),
        STYLE_PROVIDER_PRIORITY_APPLICATION=600,
        Orientation=types.SimpleNamespace(VERTICAL=1),
        Align=types.SimpleNamespace(CENTER=3),
        main=lambda: None,
        main_quit=None,
    )
    repository.WebKit2 = types.SimpleNamespace(
        WebView=lambda: view, LoadEvent=types.SimpleNamespace(STARTED=STARTED, FINISHED=FINISHED)
    )
    gi = types.ModuleType("gi")
    gi.require_version = lambda _name, _version: None
    gi.repository = repository
    monkeypatch.setitem(sys.modules, "gi", gi)
    monkeypatch.setitem(sys.modules, "gi.repository", repository)
    spec = importlib.util.spec_from_file_location("kiosk_view", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

    def start(url: str) -> tuple[Widget, Widget]:
        monkeypatch.setattr(sys, "argv", ["kiosk-view.py", url])
        assert module.main() == 0
        browser, waiting = overlays[0].children  # надпись лежит поверх браузера
        assert browser is view
        return windows[0], waiting

    return start, view, timers


def test_window_says_terminal_is_starting_until_page_is_loaded(window):
    """Экран запущен раньше программы: «Терминал запускается», а когда страница загрузилась — она."""
    start, view, timers = window
    with socket.socket() as placeholder:
        placeholder.bind(("127.0.0.1", 0))
        port = placeholder.getsockname()[1]
    url = f"http://127.0.0.1:{port}/"

    frame, waiting = start(url)
    assert "Терминал запускается" in waiting.texts()
    assert view.pages == []
    assert len(timers) == 1
    tick = timers[0]

    # Программа ещё не отвечает: таймер остаётся и каждый раз перерисовывает окно — на модели
    # приставки первый кадр неподвижного окна доходил до экрана не целиком.
    drawn = frame.redraws
    assert tick() is True
    assert frame.redraws == drawn + 1
    assert view.pages == []

    with socket.socket() as program:
        program.bind(("127.0.0.1", port))
        program.listen()
        assert tick() is True  # ответила — страница запрошена; надпись ещё на экране, таймер остаётся
        assert tick() is True
    assert view.pages == [url]  # второй раз страницу не запрашиваем
    assert waiting.get_visible()

    loaded = view.handlers["load-changed"]
    loaded(view, STARTED)
    assert waiting.get_visible()
    loaded(view, FINISHED)
    assert not waiting.get_visible()
    assert tick() is False  # страница на экране — таймер больше не нужен
    assert len(timers) == 1


def test_window_asks_for_page_at_once_when_program_is_up(window):
    """Экран перезапустили при работающей программе: страница запрошена сразу, надпись — до её загрузки."""
    start, view, timers = window
    with socket.socket() as program:
        program.bind(("127.0.0.1", 0))
        program.listen()
        url = f"http://127.0.0.1:{program.getsockname()[1]}/"
        _frame, waiting = start(url)
    assert view.pages == [url]
    assert len(timers) == 1
    assert waiting.get_visible()
    view.handlers["load-changed"](view, FINISHED)
    assert not waiting.get_visible()
    assert timers[0]() is False


def test_failed_page_keeps_the_text_and_is_asked_again_by_one_timer(window):
    """Страница не открылась — надпись остаётся, запрос повторяет один таймер, сколько бы ошибок ни пришло."""
    start, view, timers = window
    with socket.socket() as program:
        program.bind(("127.0.0.1", 0))
        program.listen()
        url = f"http://127.0.0.1:{program.getsockname()[1]}/"
        _frame, waiting = start(url)
        failed, loaded = view.handlers["load-failed"], view.handlers["load-changed"]

        loaded(view, STARTED)
        assert failed(view, None, url, None) is True  # страницу ошибки WebKit не показываем
        assert failed(view, None, url, None) is True
        loaded(view, FINISHED)  # WebKit сообщает «загрузка окончена» и после ошибки
        assert waiting.get_visible()
        assert len(timers) == 1

        assert timers[0]() is True  # программа отвечает — страница запрошена ещё раз
        assert view.pages == [url, url]
        loaded(view, STARTED)
        loaded(view, FINISHED)
        assert not waiting.get_visible()
        assert timers[0]() is False

        # Страница отказала уже после того, как была на экране: таймер заводится заново.
        assert failed(view, None, url, None) is True
        assert len(timers) == 2
        assert timers[1]() is False  # страница запрошена, надписи нет — таймер снова не нужен
        assert view.pages == [url, url, url]
