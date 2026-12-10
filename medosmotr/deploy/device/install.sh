#!/usr/bin/env bash
# Установка программы терминала на одноплатный компьютер с Ubuntu 22.04 или новее
# (или Armbian на её основе). Запускать от root из папки medosmotr:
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
# Экран: композитор cage и лёгкий браузер cog. Не найдутся — терминал будет работать
# без экрана, страницу http://127.0.0.1:8090 можно открыть любым браузером.
apt-get install -y --no-install-recommends cage cog || echo "!! cage/cog не установлены — экран настройте вручную"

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
"$PREFIX/venv/bin/pip" install --quiet --upgrade pip
"$PREFIX/venv/bin/pip" install --quiet --upgrade "$SOURCE/device[ble,i2c,serial]"
ln -sf "$PREFIX/venv/bin/medosmotr-device" /usr/local/bin/medosmotr-device

echo "== Настройки"
install -d -m 0750 -o root -g medosmotr /etc/medosmotr
if [[ ! -f /etc/medosmotr/device.toml ]]; then
    install -m 0640 -o root -g medosmotr "$HERE/device.example.toml" /etc/medosmotr/device.toml
    echo "   создан /etc/medosmotr/device.toml — впишите адрес сервера, номер и ключ терминала"
fi
install -d -m 0750 -o medosmotr -g medosmotr /var/lib/medosmotr

echo "== Службы"
install -m 0644 "$HERE/medosmotr-device.service" /etc/systemd/system/medosmotr-device.service
install -m 0644 "$HERE/medosmotr-kiosk.service" /etc/systemd/system/medosmotr-kiosk.service
systemctl daemon-reload
systemctl enable systemd-timesyncd.service medosmotr-device.service
if command -v cage >/dev/null && command -v cog >/dev/null; then
    systemctl enable medosmotr-kiosk.service
    systemctl set-default graphical.target
fi

echo
echo "Готово. Версия и контрольная сумма программы: $(medosmotr-device version)"
echo "Дальше:"
echo "  1. отредактируйте /etc/medosmotr/device.toml"
echo "  2. проверьте приборы:  sudo -u medosmotr medosmotr-device check"
echo "  3. запустите:          systemctl start medosmotr-device medosmotr-kiosk"
echo "  4. журнал:             journalctl -u medosmotr-device -f"
