#!/usr/bin/python3
"""Запасной браузер экрана терминала: одна страница во весь экран, без меню и панелей.

Нужен там, где в системе нет пакета cog (например, Ubuntu 24.04). Работает на WebKitGTK:
пакеты python3-gi, gir1.2-gtk-3.0 и gir1.2-webkit2-4.1 ставит install.sh. Запускается
службой medosmotr-kiosk внутри композитора cage — через /opt/medosmotr/kiosk-browser.

Если страница не открылась (программа терминала ещё запускается), пробует снова каждые
две секунды. Если упал процесс отрисовки — завершается, и systemd запускает экран заново.
"""

import sys

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import GLib, Gtk, WebKit2  # noqa: E402

RETRY_SECONDS = 2


def main() -> int:
    url = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8090/"
    window = Gtk.Window()
    window.set_decorated(False)
    window.connect("destroy", Gtk.main_quit)

    view = WebKit2.WebView()
    settings = view.get_settings()
    settings.set_enable_developer_extras(False)
    settings.set_enable_back_forward_navigation_gestures(False)

    def retry() -> bool:
        view.load_uri(url)
        return False

    def on_failed(*_args: object) -> bool:
        GLib.timeout_add_seconds(RETRY_SECONDS, retry)
        return True  # своя обработка: страницу ошибки WebKit не показываем

    def on_crash(*_args: object) -> None:
        print("kiosk-view: процесс отрисовки завершился — выходим, экран перезапустит systemd", file=sys.stderr)
        sys.exit(1)

    view.connect("load-failed", on_failed)
    view.connect("web-process-terminated", on_crash)
    view.connect("context-menu", lambda *_args: True)  # без меню по долгому нажатию

    window.add(view)
    window.fullscreen()
    window.show_all()
    view.load_uri(url)
    Gtk.main()
    return 0


if __name__ == "__main__":
    sys.exit(main())
