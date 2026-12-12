#!/usr/bin/env bash
# Установка программы терминала на плату ТВ-приставки с Armbian — сборкой Linux
# на основе Ubuntu 22.04 или новее. Запускать от root из папки medosmotr:
#
#   sudo deploy/device/install.sh
#
# Скрипт ставит пакеты, создаёт пользователей, окружение Python в /opt/medosmotr,
# службы systemd и образец настроек. Повторный запуск обновляет программу и
# ничего не затирает в /etc/medosmotr.
#
# НА РЕАЛЬНОМ ЖЕЛЕЗЕ НЕ ПРОВЕРЯЛОСЬ: проверены только шаги, не зависящие от платы
# (окружение Python, установка пакета, запуск агента).
set -euo pipefail

if [[ $EUID -ne 0 ]]; then
    echo "Запустите от root: sudo $0" >&2
    exit 1
fi

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SOURCE="$(cd "$HERE/../.." && pwd)"          # папка medosmotr
PREFIX=/opt/medosmotr

echo "== Пакеты"
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y --no-install-recommends \
    python3 python3-venv ffmpeg v4l-utils \
    bluez i2c-tools gpiod \
    systemd-timesyncd
# Экран: композитор cage и браузер во весь экран. Браузер — наше окно на WebKitGTK
# (kiosk-view.py): с ним экран проверен на модели приставки. Нет пакетов WebKitGTK — ставится
# cog; с ним экран не проверялся. Не найдётся ни то ни другое — терминал будет работать
# без экрана: страницу http://127.0.0.1:8090 можно открыть любым браузером.
KIOSK=no
if apt-get install -y --no-install-recommends cage; then
    if apt-get install -y --no-install-recommends python3-gi gir1.2-gtk-3.0 gir1.2-webkit2-4.1; then
        KIOSK=webkitgtk
    elif apt-get install -y --no-install-recommends cog; then
        KIOSK=cog
    fi
fi
[[ $KIOSK != no ]] || echo "!! cage и браузер для экрана не установлены — экран настройте вручную"

echo "== Пользователи"
id medosmotr >/dev/null 2>&1 || useradd --system --home-dir /var/lib/medosmotr --shell /usr/sbin/nologin medosmotr
id medosmotr-kiosk >/dev/null 2>&1 || useradd --create-home --shell /usr/sbin/nologin medosmotr-kiosk
for group in video i2c dialout bluetooth gpio render input; do
    getent group "$group" >/dev/null || continue
    case "$group" in
        render | input) usermod -aG "$group" medosmotr-kiosk ;;
        video) usermod -aG "$group" medosmotr; usermod -aG "$group" medosmotr-kiosk ;;
        *) usermod -aG "$group" medosmotr ;;
    esac
done

echo "== Программа"
python3 -m venv "$PREFIX/venv"
# Пакеты Python берутся из папки MEDOSMOTR_WHEELS, если она задана (при установке с карты
# это папка wheels на карте): тогда доступ к pypi.org не нужен. Иначе — из интернета.
WHEELS="${MEDOSMOTR_WHEELS:-}"
OWN=""
[[ -n "$WHEELS" ]] && OWN="$(find "$WHEELS" -maxdepth 1 -name 'medosmotr_device-*.whl' | head -n1)"
if [[ -n "$OWN" ]] && "$PREFIX/venv/bin/pip" install --quiet --disable-pip-version-check \
    --no-index --find-links "$WHEELS" --force-reinstall "${OWN}[ble,i2c,serial]"; then
    echo "   пакеты Python взяты из $WHEELS, интернет для них не понадобился"
else
    [[ -z "$WHEELS" ]] || echo "!! пакеты Python из $WHEELS не подошли — качаем из интернета"
    "$PREFIX/venv/bin/pip" install --quiet --upgrade pip
    "$PREFIX/venv/bin/pip" install --quiet --upgrade "$SOURCE/device[ble,i2c,serial]"
fi
ln -sf "$PREFIX/venv/bin/medosmotr-device" /usr/local/bin/medosmotr-device
install -m 0755 "$HERE/kiosk-browser" "$PREFIX/kiosk-browser"
# Окно на WebKitGTK кладётся только там, где для него нашлись пакеты: kiosk-browser берёт его,
# если оно лежит рядом, иначе запускает cog.
if [[ $KIOSK == webkitgtk ]]; then
    install -m 0644 "$HERE/kiosk-view.py" "$PREFIX/kiosk-view.py"
else
    rm -f "$PREFIX/kiosk-view.py"
fi

echo "== Настройки"
install -d -m 0750 -o root -g medosmotr /etc/medosmotr
if [[ ! -f /etc/medosmotr/device.toml ]]; then
    install -m 0640 -o root -g medosmotr "$HERE/device.example.toml" /etc/medosmotr/device.toml
    echo "   создан /etc/medosmotr/device.toml — впишите адрес сервера, номер и ключ терминала"
fi
install -d -m 0750 -o medosmotr -g medosmotr /var/lib/medosmotr
# Папка просьб к службе обслуживания: сама папка — root, писать в requests может только
# программа терминала, ответы в results пишет только root.
install -d -m 0755 -o root -g root /var/lib/medosmotr-maint /var/lib/medosmotr-maint/results
install -d -m 0770 -o medosmotr -g root /var/lib/medosmotr-maint/requests
if [[ ! -f /etc/medosmotr/remote.env ]]; then
    install -m 0640 -o root -g root "$HERE/remote.env.example" /etc/medosmotr/remote.env.example
fi

echo "== Службы"
install -m 0644 "$HERE/medosmotr-device.service" /etc/systemd/system/medosmotr-device.service
install -m 0644 "$HERE/medosmotr-kiosk.service" /etc/systemd/system/medosmotr-kiosk.service
# Правило перезапускает экран, если видеокарта «появилась» уже после его запуска.
install -m 0644 "$HERE/medosmotr-kiosk.rules" /etc/udev/rules.d/99-medosmotr-kiosk.rules
udevadm control --reload || true
install -m 0755 "$HERE/medosmotr-maint" /usr/local/sbin/medosmotr-maint
install -m 0644 "$HERE/medosmotr-maint.path" /etc/systemd/system/medosmotr-maint.path
install -m 0644 "$HERE/medosmotr-maint.service" /etc/systemd/system/medosmotr-maint.service
# Часы по серверу: у платы нет часов с батарейкой, а служба времени в сети может молчать.
install -m 0755 "$HERE/medosmotr-clock" /usr/local/sbin/medosmotr-clock
install -m 0644 "$HERE/medosmotr-clock.service" /etc/systemd/system/medosmotr-clock.service
install -m 0644 "$HERE/medosmotr-clock.timer" /etc/systemd/system/medosmotr-clock.timer
# Удалённый доступ: служба ставится, но не включается — её запускает администратор из кабинета.
install -m 0644 "$HERE/medosmotr-remote.service" /etc/systemd/system/medosmotr-remote.service
# Аппаратный сторожевой таймер: зависшая система перезагрузит себя сама.
install -d -m 0755 /etc/systemd/system.conf.d
install -m 0644 "$HERE/watchdog.conf" /etc/systemd/system.conf.d/medosmotr-watchdog.conf
systemctl daemon-reload
systemctl enable systemd-timesyncd.service medosmotr-device.service medosmotr-maint.path \
    medosmotr-clock.service medosmotr-clock.timer
systemctl start medosmotr-maint.path
# Сверка часов по серверу запускается сразу только с уже заполненными настройками. Пока в них
# образец, служба часов стучалась бы по адресу из образца: при установке с карты это давало
# на экране красную строку «FAILED … часы по серверу», хотя установка шла как надо.
# Таймер включён, поэтому заработает при следующем включении — или командой из подсказки ниже.
if cmp -s "$HERE/device.example.toml" /etc/medosmotr/device.toml; then
    echo "   сверка часов по серверу начнётся, когда в настройки впишут адрес сервера"
else
    systemctl start medosmotr-clock.timer
fi
if [[ $KIOSK != no ]]; then
    echo "   экран: cage и браузер $KIOSK"
    systemctl enable medosmotr-kiosk.service
    systemctl set-default graphical.target
fi

echo
echo "Готово. Версия и контрольная сумма программы: $(medosmotr-device version)"
echo "Дальше:"
echo "  1. отредактируйте /etc/medosmotr/device.toml"
echo "  2. проверьте приборы:  sudo -u medosmotr medosmotr-device check"
echo "  3. запустите:          systemctl start medosmotr-clock.timer medosmotr-device medosmotr-kiosk"
echo "  4. журнал:             journalctl -u medosmotr-device -f"
echo "  5. удалённый доступ:   заполните /etc/medosmotr/remote.env (образец рядом) — см. docs/operations.md"
