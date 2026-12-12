#!/usr/bin/python3
"""Браузер экрана терминала: одна страница во весь экран, без меню и панелей.

Работает на WebKitGTK: пакеты python3-gi, gir1.2-gtk-3.0 и gir1.2-webkit2-4.1 ставит
install.sh. Запускается службой medosmotr-kiosk внутри композитора cage — через
/opt/medosmotr/kiosk-browser. Где этих пакетов нет, экран показывает cog.

Экран запускается раньше программы терминала. Пока страница терминала не загрузилась, поверх
окна браузера лежит надпись «Терминал запускается»: её рисует само окно, а не браузер, поэтому
она появляется раньше страницы и не зависит от программы терминала. Раз в две секунды окно
проверяет, не открылся ли адрес программы, и запрашивает страницу, когда открылся; заодно
перерисовывает себя, пока надпись на экране. Если упал процесс отрисовки — завершается,
и systemd запускает экран заново.
"""

import socket
import sys
from urllib.parse import urlsplit

import gi

gi.require_version("Gdk", "3.0")
gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import Gdk, GLib, Gtk, WebKit2  # noqa: E402

RETRY_SECONDS = 2
BACKGROUND = "#0d1f24"  # фон страницы терминала: окно не мигает светлым, пока страница грузится
WAITING_TITLE = "Терминал запускается"
WAITING_HINT = "Если надпись не меняется дольше пяти минут, сообщите администратору"
# Размер букв — доля высоты экрана, как на странице терминала.
STYLE = """
window, .waiting {{ background-color: {background}; }}
.waiting-title {{ color: #f2f7f8; font-weight: 700; font-size: {title}px; }}
.waiting-hint {{ color: #9db4ba; font-size: {hint}px; }}
"""


def screen_height() -> int:
    display = Gdk.Display.get_default()
    monitor = display.get_monitor(0) if display is not None and display.get_n_monitors() else None
    return monitor.get_geometry().height if monitor is not None else 720


def main() -> int:
    url = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8090/"
    address = urlsplit(url)
    height = screen_height()
    style = Gtk.CssProvider()
    style.load_from_data(
        STYLE.format(background=BACKGROUND, title=height * 6 // 100, hint=height * 28 // 1000).encode()
    )
    Gtk.StyleContext.add_provider_for_screen(Gdk.Screen.get_default(), style, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)

    window = Gtk.Window()
    window.set_decorated(False)
    window.connect("destroy", Gtk.main_quit)

    view = WebKit2.WebView()
    background = Gdk.RGBA()
    background.parse(BACKGROUND)
    view.set_background_color(background)
    settings = view.get_settings()
    settings.set_enable_developer_extras(False)
    settings.set_enable_back_forward_navigation_gestures(False)

    # Надпись поверх браузера: закрывает его целиком, пока страница терминала не загрузилась.
    waiting = Gtk.EventBox()
    waiting.get_style_context().add_class("waiting")
    lines = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=height * 3 // 100)
    lines.set_halign(Gtk.Align.CENTER)
    lines.set_valign(Gtk.Align.CENTER)
    for text, name in ((WAITING_TITLE, "waiting-title"), (WAITING_HINT, "waiting-hint")):
        line = Gtk.Label(label=text)
        line.get_style_context().add_class(name)
        lines.add(line)
    waiting.add(lines)

    loading = False  # страница запрошена и не отказала
    ticking = False  # работает ли таймер: он всегда один

    def program_answers() -> bool:
        try:
            socket.create_connection((address.hostname, address.port or 80), timeout=0.5).close()
        except OSError:
            return False
        return True

    def tick() -> bool:
        """Раз в две секунды, пока на экране надпись или страница не запрошена."""
        nonlocal loading, ticking
        # Там, где нет видеоускорителя и композитор рисует программно (так на модели приставки),
        # первый кадр неподвижного окна доходил до экрана уголком и оставался таким, пока окно
        # не перерисуют. Поэтому, пока надпись на экране, окно перерисовывается каждый раз.
        window.queue_draw()
        if not loading and program_answers():
            loading = True
            view.load_uri(url)
        ticking = waiting.get_visible() or not loading
        return ticking

    def keep_ticking() -> None:
        nonlocal ticking
        if not ticking:
            ticking = True
            GLib.timeout_add_seconds(RETRY_SECONDS, tick)

    def on_failed(*_args: object) -> bool:
        # Страницу ошибки WebKit не показываем: на экране остаётся то, что было, а запрос повторяется.
        nonlocal loading
        loading = False
        keep_ticking()
        return True

    def on_load_changed(_view: object, event: object) -> None:
        # «Загрузка окончена» приходит и после ошибки — тогда надпись остаётся.
        if event == WebKit2.LoadEvent.FINISHED and loading:
            waiting.hide()

    def on_crash(*_args: object) -> None:
        print("kiosk-view: процесс отрисовки завершился — выходим, экран перезапустит systemd", file=sys.stderr)
        sys.exit(1)

    view.connect("load-failed", on_failed)
    view.connect("load-changed", on_load_changed)
    view.connect("web-process-terminated", on_crash)
    view.connect("context-menu", lambda *_args: True)  # без меню по долгому нажатию

    layers = Gtk.Overlay()
    layers.add(view)
    layers.add_overlay(waiting)
    window.add(layers)
    window.fullscreen()
    window.show_all()
    tick()  # программа уже отвечает — страница запрошена сразу
    GLib.timeout_add_seconds(RETRY_SECONDS, tick)  # надпись на экране, значит таймер нужен
    Gtk.main()
    return 0


if __name__ == "__main__":
    sys.exit(main())
