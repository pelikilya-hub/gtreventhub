#!/usr/bin/env bash
# Установка терминала с карты памяти. Работает на приставке, загруженной с карты:
# подбирает файл описания платы, ставит программу, вписывает настройки, закрывает вход
# с паролем по умолчанию и — если разрешено в card.conf — переносит систему во
# встроенную память приставки (Android при этом стирается).
#
# Запускается сам при загрузке с карты, подготовленной make-card.sh. Вручную:
#
#   sudo bash /boot/medosmotr/setup.sh
#
# Повторный запуск безопасен: сделанные шаги пропускаются. Система, уже работающая из
# встроенной памяти, не трогается. Журнал — рядом, в setup.log: карту можно вынуть и
# прочитать его на любом компьютере.
#
# НА НАСТОЯЩЕЙ ПРИСТАВКЕ НЕ ПРОВЕРЯЛОСЬ: проверено на симуляторе платы (tools/boxsim),
# где загрузчик приставки и программа переноса armbian-install заменены заглушками.
set -uo pipefail

CARD_DIR="${MEDOSMOTR_CARD_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
BOOT_DIR="${MEDOSMOTR_BOOT_DIR:-/boot}"
SYS_DIR="${MEDOSMOTR_SYS_DIR:-/sys}"
CONF="$CARD_DIR/card.conf"
LOG="$CARD_DIR/setup.log"
DTB_STATE="$CARD_DIR/dtb.state"
SRC_DIR=/opt/medosmotr-src
PREFIX=/opt/medosmotr
DEVICE_TOML=/etc/medosmotr/device.toml
KEY_PLACEHOLDER="НЕ-ЗАДАН"
DEFAULT_CANDIDATES="meson-sm1-x96-max-plus.dtb meson-sm1-x96-max-plus-2101.dtb meson-sm1-x96-max-plus-q2.dtb meson-sm1-x96-max-plus-100m.dtb meson-sm1-x96-max-plus-q1.dtb meson-sm1-x96-max-plus-a100.dtb meson-sm1-x96-max-plus-ip1001m.dtb"

# ------------------------------------------------------------------ журнал

say() {
    local line
    line="$(date '+%Y-%m-%d %H:%M:%S') $*"
    echo "$line"
    echo "$line" >>"$LOG" 2>/dev/null || true
    screen "$*"
}

# Экран приставки: человек без клавиатуры должен видеть, что происходит. Если сценарий
# запущен руками с этого же экрана, строка уже напечатана — второй раз её не пишем.
screen() {
    [[ -w /dev/tty1 && -z "${MEDOSMOTR_NO_TTY:-}" ]] || return 0
    [[ -t 1 ]] && return 0
    echo "МЕДОСМОТР: $*" >/dev/tty1 2>/dev/null || true
}

# Долгий шаг: раз в минуту писать на экран, что установка идёт, — иначе экран молчит
# десять минут и приставку хочется выключить.
PULSE_PID=""
pulse_start() {
    local what="$1" began=$SECONDS
    (
        while sleep 60; do
            screen "$what: идёт $(((SECONDS - began) / 60)) мин. Не выключайте питание."
        done
    ) &
    PULSE_PID=$!
}

pulse_stop() {
    [[ -n "$PULSE_PID" ]] || return 0
    kill "$PULSE_PID" 2>/dev/null
    wait "$PULSE_PID" 2>/dev/null
    PULSE_PID=""
}

fail() {
    say "ОШИБКА: $*"
    sync
    exit 1
}

# ------------------------------------------------------------- настройки

# Значение из card.conf. Файл не исполняется: читаются только строки ИМЯ=значение.
conf_get() {
    local name="$1" default="${2:-}" line value
    [[ -f "$CONF" ]] || {
        echo "$default"
        return
    }
    line="$(grep -E "^[[:space:]]*${name}=" "$CONF" | tail -n1 | tr -d '\r')"
    if [[ -z "$line" ]]; then
        echo "$default"
        return
    fi
    value="${line#*=}"
    # Пробелы по краям и парные кавычки убираются.
    value="$(sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//' <<<"$value")"
    if [[ "$value" =~ ^\"(.*)\"$ || "$value" =~ ^\'(.*)\'$ ]]; then
        value="${BASH_REMATCH[1]}"
    fi
    echo "${value:-$default}"
}

# Вписать значение в card.conf (нужно, чтобы стереть ключ терминала после переноса в настройки).
conf_set() {
    local name="$1" value="$2"
    [[ -f "$CONF" ]] || return 0
    if grep -qE "^[[:space:]]*${name}=" "$CONF"; then
        sed -i -E "s|^[[:space:]]*${name}=.*|${name}=${value}|" "$CONF"
    else
        echo "${name}=${value}" >>"$CONF"
    fi
}

# Значение годится для строки в файле настроек TOML: без кавычек, обратной черты и переводов строки.
toml_safe() {
    [[ "$1" != *\"* && "$1" != *\\* && "$1" != *$'\n'* ]]
}

# ------------------------------------------------------- где мы запущены

root_label() {
    findmnt -no LABEL / 2>/dev/null || true
}

# Система работает из встроенной памяти: программа переноса даёт ей метку ROOTFS_EMMC.
on_internal() {
    [[ "${MEDOSMOTR_ROOT_LABEL:-$(root_label)}" == *_EMMC ]]
}

# Номер, по которому одну приставку можно отличить от другой: настройки с ключом
# терминала не должны переехать на чужую плату вместе с картой.
board_id() {
    local path value
    for path in /proc/device-tree/serial-number "$SYS_DIR/firmware/devicetree/base/serial-number"; do
        if [[ -r "$path" ]]; then
            value="$(tr -d '\0' <"$path")"
            [[ -n "$value" ]] && echo "serial:$value" && return
        fi
    done
    value="$(awk -F': ' '/^Serial/ {print $2; exit}' /proc/cpuinfo 2>/dev/null)"
    [[ -n "$value" ]] && echo "cpu:$value" && return
    for path in "$SYS_DIR"/block/mmcblk*/device/cid; do
        [[ -r "$path" ]] && echo "emmc:$(cat "$path")" && return
    done
    for path in "$SYS_DIR"/class/net/e*/address; do
        [[ -r "$path" ]] && echo "mac:$(cat "$path")" && return
    done
    echo "unknown"
}

# -------------------------------------------- файл описания платы (dtb)

dtb_current() {
    [[ -f "$BOOT_DIR/uEnv.txt" ]] || return 0
    sed -n -E 's|^FDT=.*/([^/[:space:]]+)[[:space:]]*$|\1|p' "$BOOT_DIR/uEnv.txt" | tail -n1
}

dtb_set() {
    sed -i -E "s|^FDT=.*|FDT=/dtb/amlogic/$1|" "$BOOT_DIR/uEnv.txt"
}

dtb_exists() {
    [[ -f "$BOOT_DIR/dtb/amlogic/$1" ]]
}

dtb_tried() {
    [[ -f "$DTB_STATE" ]] && grep -qE "^$1 " "$DTB_STATE"
}

dtb_record() {
    echo "$1 net=$2 bt=$3 mem=$4" >>"$DTB_STATE"
}

dtb_chosen() {
    [[ -f "$DTB_STATE" ]] && sed -n -E 's/^chosen (.+)$/\1/p' "$DTB_STATE" | tail -n1
}

# Следующий файл из списка, который есть на карте и ещё не пробовался.
dtb_next() {
    local name
    for name in $1; do
        dtb_exists "$name" || continue
        dtb_tried "$name" && continue
        echo "$name"
        return
    done
}

# Лучший из опробованных с сетью: сначала те, с которыми видна встроенная память, затем —
# с которыми работает Bluetooth. При равенстве — первый по списку.
dtb_best() {
    [[ -f "$DTB_STATE" ]] || return 0
    awk '$2 == "net=1" {
            score = ($4 == "mem=1" ? 2 : 0) + ($3 == "bt=1" ? 1 : 0)
            if (best == "" || score > top) { best = $1; top = score }
        }
        END { print best }' "$DTB_STATE"
}

net_ok() {
    ip -4 route show default 2>/dev/null | grep -q .
}

wait_net() {
    local seconds="$1" i
    for ((i = 0; i <= seconds; i++)); do
        net_ok && return 0
        ((i < seconds)) && sleep 1
    done
    return 1
}

bt_ok() {
    compgen -G "$SYS_DIR/class/bluetooth/hci*" >/dev/null
}

# Диск, с которого загружена система (карта).
root_disk() {
    if [[ -n "${MEDOSMOTR_ROOT_DISK:-}" ]]; then
        echo "$MEDOSMOTR_ROOT_DISK"
        return
    fi
    lsblk -no PKNAME "$(findmnt -no SOURCE /)" 2>/dev/null | head -n1
}

# Встроенная память видна системе: есть несъёмный диск, кроме карты. С чужим файлом
# описания платы её может не быть — тогда переносить систему некуда.
internal_ok() {
    local path name card
    card="$(root_disk)"
    for path in "$SYS_DIR"/block/*; do
        name="${path##*/}"
        case "$name" in
            "$card" | zram* | loop* | ram* | sr* | mtdblock* | dm-* | md* | nbd*) continue ;;
        esac
        [[ "$(cat "$path/removable" 2>/dev/null)" == "1" ]] && continue
        [[ -e "$path" ]] && return 0
    done
    return 1
}

request_reboot() {
    say "$1 Перезагрузка."
    sync
    if [[ -n "${MEDOSMOTR_NO_REBOOT:-}" ]]; then
        exit 75
    fi
    systemctl reboot
    exit 0
}

# Подобрать файл описания платы. У X96 Max+ под одним названием восемь разных плат, и у
# каждой свой файл: с чужим файлом система запускается, но остаётся без сети по кабелю,
# без встроенной памяти или без Bluetooth. Проверяем по очереди, каждый раз с перезагрузкой.
stage_dtb() {
    [[ -f "$BOOT_DIR/uEnv.txt" ]] || return 0
    local want candidates current net bt mem next best need_bt need_mem
    want="$(conf_get DTB auto)"
    candidates="$(conf_get DTB_CANDIDATES "$DEFAULT_CANDIDATES")"
    need_bt="$(conf_get DTB_REQUIRE_BT no)"
    need_mem="$(conf_get TO_INTERNAL no)"
    current="$(dtb_current)"

    if [[ "$want" != "auto" ]]; then
        dtb_exists "$want" || fail "файла описания платы $want нет в $BOOT_DIR/dtb/amlogic"
        if [[ "$current" != "$want" ]]; then
            dtb_set "$want"
            request_reboot "Файл описания платы: $want (задан в card.conf)."
        fi
        return 0
    fi

    [[ -n "$(dtb_chosen)" ]] && return 0

    net=0 bt=0 mem=0
    wait_net "$(conf_get NET_WAIT 45)" && net=1
    bt_ok && bt=1
    internal_ok && mem=1
    dtb_record "$current" "$net" "$bt" "$mem"
    say "Файл описания платы $current: сеть — $([[ $net == 1 ]] && echo есть || echo нет), встроенная память — $([[ $mem == 1 ]] && echo видна || echo "не видна"), Bluetooth — $([[ $bt == 1 ]] && echo есть || echo нет)."

    if [[ $net == 1 && ($bt == 1 || "$need_bt" != "yes") && ($mem == 1 || "$need_mem" != "yes") ]]; then
        echo "chosen $current" >>"$DTB_STATE"
        return 0
    fi
    next="$(dtb_next "$candidates")"
    if [[ -n "$next" ]]; then
        dtb_set "$next"
        request_reboot "Пробуем следующий файл описания платы: $next."
    fi
    best="$(dtb_best)"
    if [[ -z "$best" ]]; then
        fail "сети нет ни с одним файлом описания платы. Проверьте кабель сети и повторите; список опробованных — в dtb.state"
    fi
    echo "chosen $best" >>"$DTB_STATE"
    if [[ "$best" != "$current" ]]; then
        dtb_set "$best"
        request_reboot "Лучший из опробованных файлов описания платы: $best."
    fi
    return 0
}

# --------------------------------------------------------------- часы

# Время из заголовка Date ответа сервера, в виде, понятном команде date.
http_date() {
    local url="$1" header
    if command -v curl >/dev/null; then
        header="$(curl -sI --max-time 10 "$url" 2>/dev/null | tr -d '\r' | sed -n -E 's/^[Dd]ate:[[:space:]]*//p' | head -n1)"
    else
        header="$(python3 -c 'import sys, urllib.request
try:
    print(urllib.request.urlopen(sys.argv[1], timeout=10).headers.get("Date", ""))
except Exception as exc:
    print(getattr(exc, "headers", {}).get("Date", "") if hasattr(exc, "headers") else "")' "$url" 2>/dev/null)"
    fi
    echo "$header"
}

# У приставки нет батарейки часов. С неверным временем не ставятся пакеты и не проходит
# проверка сертификатов. Если служба времени не справилась, берём время у своего сервера.
stage_time() {
    local i header server
    for ((i = 0; i < 20; i++)); do
        [[ "$(timedatectl show -p NTPSynchronized --value 2>/dev/null)" == "yes" ]] && return 0
        sleep 1
    done
    server="$(conf_get SERVER_URL)"
    [[ -n "$server" ]] || return 0
    header="$(http_date "$server/api/health")"
    if [[ -n "$header" ]] && date -u -s "$header" >/dev/null 2>&1; then
        say "Служба времени не ответила; часы выставлены по серверу: $(date '+%Y-%m-%d %H:%M:%S %Z')."
    else
        say "Часы сверить не удалось: ни служба времени, ни сервер не ответили."
    fi
    return 0
}

# ------------------------------------------------------------ программа

build_id() {
    if [[ -f "$CARD_DIR/build-id" ]]; then
        cat "$CARD_DIR/build-id"
    elif [[ -f "$CARD_DIR/medosmotr.tar.gz" ]]; then
        sha256sum "$CARD_DIR/medosmotr.tar.gz" | cut -c1-16
    fi
}

stage_install() {
    local id
    id="$(build_id)"
    if [[ -n "$id" && -x "$PREFIX/venv/bin/medosmotr-device" && "$(cat "$PREFIX/card-build-id" 2>/dev/null)" == "$id" ]]; then
        say "Программа терминала уже установлена (сборка $id)."
        return 0
    fi
    [[ -f "$CARD_DIR/medosmotr.tar.gz" ]] || fail "на карте нет файла medosmotr.tar.gz"
    net_ok || wait_net 60 || fail "для установки пакетов нужна сеть: подключите кабель"
    say "Установка программы терминала (сборка $id): пакеты системы и окружение Python. Это несколько минут."
    rm -rf "$SRC_DIR"
    mkdir -p "$SRC_DIR"
    tar -xzf "$CARD_DIR/medosmotr.tar.gz" -C "$SRC_DIR" || fail "архив программы на карте повреждён"
    pulse_start "Установка программы"
    # Пакеты Python лежат на карте (их положил make-card.sh) — pypi.org приставке не нужен.
    local wheels=""
    [[ -d "$CARD_DIR/wheels" ]] && wheels="$CARD_DIR/wheels"
    if ! MEDOSMOTR_WHEELS="$wheels" bash "$SRC_DIR/medosmotr/deploy/device/install.sh" >>"$LOG" 2>&1; then
        pulse_stop
        fail "установка не прошла — подробности выше в этом журнале"
    fi
    pulse_stop
    echo "$id" >"$PREFIX/card-build-id"
    say "Программа установлена: $("$PREFIX/venv/bin/medosmotr-device" version 2>/dev/null | head -n1)"
}

# Настройки для проверки без приборов: все приборы и камера — эмуляторы.
write_stand_config() {
    cat >"$DEVICE_TOML" <<EOF
# Создано установкой с карты, профиль stand: приборы и камера — эмуляторы.
# Боевой сервер такой терминал к осмотрам не допустит.
[server]
url = "$1"
serial = "$2"
key = "$3"

[kiosk]
listen = "127.0.0.1:8090"

[agent]
model = "стенд на плате приставки"
spool_dir = "/var/lib/medosmotr/spool"

[camera]
driver = "ffmpeg"
source = "test"
size = "$(conf_get STAND_CAMERA_SIZE 1280x720)"
fps = 15

[environment]
driver = "sim"

[sim]
scenario = "normal"
speed = $(conf_get STAND_SIM_SPEED 1.0)
EOF
}

# Заменить три строки раздела [server] в существующем файле настроек.
write_server_section() {
    awk -v url="$1" -v serial="$2" -v key="$3" '
        /^\[/ { section = $0 }
        section == "[server]" && /^url[[:space:]]*=/ { print "url = \"" url "\""; next }
        section == "[server]" && /^serial[[:space:]]*=/ { print "serial = \"" serial "\""; next }
        section == "[server]" && /^key[[:space:]]*=/ { print "key = \"" key "\""; next }
        { print }
    ' "$DEVICE_TOML" >"$DEVICE_TOML.new" && cat "$DEVICE_TOML.new" >"$DEVICE_TOML"
    rm -f "$DEVICE_TOML.new"
}

stage_configure() {
    local url serial key profile board old_board old_key
    url="$(conf_get SERVER_URL)"
    serial="$(conf_get DEVICE_SERIAL)"
    key="$(conf_get DEVICE_KEY)"
    profile="$(conf_get PROFILE real)"
    board="$(board_id)"
    old_board="$(cat /etc/medosmotr/board-id 2>/dev/null)"
    [[ -n "$url" && -n "$serial" ]] || fail "в card.conf не заданы SERVER_URL и DEVICE_SERIAL"
    if ! { toml_safe "$url" && toml_safe "$serial" && toml_safe "$key"; }; then
        fail "в SERVER_URL, DEVICE_SERIAL и DEVICE_KEY нельзя кавычки и обратную черту"
    fi

    if [[ -z "$key" ]]; then
        old_key="$(awk '/^\[/ {s=$0} s=="[server]" && /^key[[:space:]]*=/ {gsub(/^key[[:space:]]*=[[:space:]]*"|"[[:space:]]*(#.*)?$/, ""); print; exit}' "$DEVICE_TOML" 2>/dev/null)"
        if [[ -n "$old_key" && "$old_key" != "$KEY_PLACEHOLDER" && "$old_board" == "$board" ]]; then
            key="$old_key" # та же плата, ключ уже вписан прошлым запуском
        else
            key="$KEY_PLACEHOLDER"
            say "ВНИМАНИЕ: ключ терминала (DEVICE_KEY) в card.conf не задан. Терминал запустится, но сервер его не узнает, пока ключ не вписан в $DEVICE_TOML."
        fi
    fi

    install -d -m 0750 -o root -g medosmotr /etc/medosmotr
    if [[ "$profile" == "stand" ]]; then
        write_stand_config "$url" "$serial" "$key"
    else
        [[ -f "$DEVICE_TOML" ]] || install -m 0640 -o root -g medosmotr "$SRC_DIR/medosmotr/deploy/device/device.example.toml" "$DEVICE_TOML"
        write_server_section "$url" "$serial" "$key"
    fi
    chown root:medosmotr "$DEVICE_TOML"
    chmod 0640 "$DEVICE_TOML"
    echo "$board" >/etc/medosmotr/board-id
    if [[ -n "$(conf_get DEVICE_KEY)" ]]; then
        conf_set DEVICE_KEY ""
        say "Ключ терминала перенесён в настройки и стёрт с карты."
    fi
    local zone
    zone="$(conf_get TIMEZONE)"
    [[ -n "$zone" ]] && timedatectl set-timezone "$zone" 2>/dev/null
    say "Настройки записаны: сервер $url, терминал $serial, профиль $profile."
}

# Образ системы выпускается с общеизвестным паролем root. Терминал с таким паролем в
# сети оставлять нельзя: вход по паролю закрывается, остаётся вход по ключу — если он задан.
stage_access() {
    local pubkey hash
    pubkey="$(conf_get SSH_AUTHORIZED_KEY)"
    hash="$(conf_get ROOT_PASSWORD_HASH)"
    rm -f /root/.not_logged_in_yet
    install -d -m 0755 /etc/ssh/sshd_config.d
    cat >/etc/ssh/sshd_config.d/00-medosmotr.conf <<'EOF'
# Создано установкой терминала: вход по сети — только по ключу.
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
EOF
    if [[ -n "$pubkey" ]]; then
        install -d -m 0700 /root/.ssh
        touch /root/.ssh/authorized_keys
        chmod 0600 /root/.ssh/authorized_keys
        grep -qxF "$pubkey" /root/.ssh/authorized_keys || echo "$pubkey" >>/root/.ssh/authorized_keys
    fi
    if [[ -n "$hash" ]]; then
        usermod -p "$hash" root
        say "Доступ: пароль root заменён на заданный в card.conf; по сети — только по ключу."
    else
        passwd -l root >/dev/null 2>&1
        say "Доступ: пароль root по умолчанию отключён; по сети — $([[ -n "$pubkey" ]] && echo "только по ключу из card.conf" || echo "закрыт (ключ в card.conf не задан)")."
    fi
    systemctl reload ssh 2>/dev/null || systemctl reload sshd 2>/dev/null || systemctl try-restart ssh 2>/dev/null || true
}

stage_check() {
    local report
    report="$(runuser -u medosmotr -- "$PREFIX/venv/bin/medosmotr-device" -c "$DEVICE_TOML" check 2>&1)"
    local code=$?
    echo "$report" >>"$LOG"
    if [[ $code -eq 0 ]]; then
        say "Проверка приборов и камеры: всё на месте."
    else
        say "Проверка приборов и камеры: есть замечания (подробности выше в журнале). Установка продолжается."
    fi
}

stage_start() {
    local i
    systemctl restart medosmotr-device.service
    systemctl is-enabled --quiet medosmotr-kiosk.service 2>/dev/null && systemctl restart medosmotr-kiosk.service
    for ((i = 0; i < 90; i++)); do
        if python3 -c 'import sys, urllib.request; urllib.request.urlopen("http://127.0.0.1:8090/state", timeout=2)' 2>/dev/null; then
            say "Терминал запущен: страница экрана отвечает."
            return 0
        fi
        sleep 1
    done
    say "ВНИМАНИЕ: программа терминала не ответила за 90 с — см. journalctl -u medosmotr-device."
    return 1
}

# ------------------------------------------- перенос во встроенную память

# Номер модели для программы переноса: строка списка моделей с тем же файлом описания платы.
box_id_for() {
    local database="${MEDOSMOTR_MODEL_DB:-/etc/model_database.conf}"
    [[ -f "$database" ]] || return 0
    sed -e 's/[[:space:]]//g' "$database" | awk -F: -v dtb="$1" '$1 ~ /^[0-9]+$/ && $4 == dtb {print $1; exit}'
}

# Контрольная сумма каталога программы: одна строка на всё содержимое.
tree_sum() {
    (cd "$1" && find . -type f -print0 | sort -z | xargs -0 sha256sum | sha256sum | cut -d' ' -f1)
}

# Что делать с системой, найденной во встроенной памяти (раздел ROOTFS_EMMC).
# Отметку installed-from-card ставит сверка после переноса: есть отметка — там готовая
# система терминала, перенос пропускается (skip). Нет отметки — перенос не закончился
# (оборвалось питание, ошибка записи) или там чужая система: переносим заново (redo).
internal_verdict() {
    if [[ -n "$1" && "$(conf_get REINSTALL no)" != "yes" ]]; then
        echo skip
    else
        echo redo
    fi
}

# Раздел /boot терминалу для работы не нужен: в нём ядро и настройки загрузчика. Образ
# подключает его как обязательный: не подключился (сбой файловой системы после отключения
# питания) — система останавливается в аварийном режиме и ждёт человека с клавиатурой.
# Терминал так стоять не должен: раздел помечается необязательным.
boot_optional() { # файл fstab
    local fstab="$1"
    [[ -f "$fstab" ]] || return 0
    sed -i -E '/^[[:space:]]*[^#[:space:]]+[[:space:]]+\/boot[[:space:]]+vfat[[:space:]]/ {
        /nofail/! s/^([[:space:]]*[^[:space:]]+[[:space:]]+\/boot[[:space:]]+vfat[[:space:]]+)([^[:space:]]+)/\1\2,nofail/
    }' "$fstab"
}

stage_transfer() {
    local id dtb box part mount_dir src_sum dst_sum marker
    id="$(build_id)"
    command -v armbian-install >/dev/null || {
        say "Перенос во встроенную память пропущен: в системе нет программы armbian-install."
        return 0
    }
    internal_ok || {
        say "ВНИМАНИЕ: встроенная память приставки системе не видна — перенос пропущен, Android не тронут. Терминал будет работать с карты. Попробуйте другой файл описания платы (DTB в card.conf)."
        return 0
    }
    mount_dir="$(mktemp -d)"
    part="$(blkid -L ROOTFS_EMMC 2>/dev/null)"
    if [[ -n "$part" ]] && mount -o ro "$part" "$mount_dir" 2>/dev/null; then
        marker="$(head -n1 "$mount_dir/etc/medosmotr/installed-from-card" 2>/dev/null)"
        umount "$mount_dir"
        if [[ "$(internal_verdict "$marker")" == "skip" ]]; then
            rmdir "$mount_dir"
            say "Во встроенной памяти уже стоит система терминала (сборка ${marker%% *}). Перенос пропущен: выньте карту и включите приставку заново. Чтобы поставить заново, задайте REINSTALL=yes."
            return 0
        fi
        [[ -n "$marker" ]] || say "Во встроенной памяти — незаконченный перенос (отметки о сверке нет). Перенос выполняется заново."
    fi
    dtb="$(dtb_current)"
    box="$(conf_get BOX_ID)"
    [[ -z "$box" ]] && box="$(box_id_for "$dtb")"
    [[ -n "$box" ]] || fail "не найден номер модели для $dtb — задайте BOX_ID в card.conf"

    say "Перенос системы во встроенную память (модель $box, $dtb). Android будет стёрт. Не выключайте питание."
    systemctl stop medosmotr-kiosk.service medosmotr-device.service 2>/dev/null
    sync
    pulse_start "Перенос во встроенную память"
    if ! printf '%s\n1\n' "$box" | armbian-install >>"$LOG" 2>&1; then
        pulse_stop
        fail "программа переноса завершилась с ошибкой — подробности выше в журнале. Система на карте цела"
    fi
    pulse_stop

    # Проверка записи: программа во встроенной памяти — та же, что на карте.
    part="$(blkid -L ROOTFS_EMMC 2>/dev/null)"
    [[ -n "$part" ]] || fail "после переноса во встроенной памяти не найден раздел ROOTFS_EMMC"
    mount "$part" "$mount_dir" || fail "раздел во встроенной памяти не читается"
    src_sum="$(tree_sum "$PREFIX")"
    dst_sum="$(tree_sum "$mount_dir$PREFIX")"
    if [[ "$src_sum" != "$dst_sum" ]] || ! cmp -s "$DEVICE_TOML" "$mount_dir$DEVICE_TOML"; then
        umount "$mount_dir"
        fail "проверка записи не сошлась: во встроенной памяти программа отличается от карты"
    fi
    boot_optional "$mount_dir/etc/fstab"
    echo "$id $(date -u '+%Y-%m-%dT%H:%M:%SZ')" >"$mount_dir/etc/medosmotr/installed-from-card"
    rm -f "$mount_dir/etc/systemd/system/multi-user.target.wants/medosmotr-card.service"
    cp "$LOG" "$mount_dir/var/log/medosmotr-card-setup.log" 2>/dev/null
    sync
    umount "$mount_dir"
    # Программа переноса копирует первый раздел карты целиком — вместе с папкой установки.
    # Во встроенной памяти она не нужна: журнал установки уже сохранён в /var/log.
    part="$(blkid -L BOOT_EMMC 2>/dev/null)"
    if [[ -n "$part" ]] && mount "$part" "$mount_dir" 2>/dev/null; then
        rm -rf "$mount_dir/medosmotr"
        sync
        umount "$mount_dir"
    fi
    rmdir "$mount_dir"
    say "Перенос завершён, запись проверена: программа во встроенной памяти совпадает с картой."
    say "ГОТОВО. Когда приставка выключится, выньте карту и включите питание заново."
    sync
    if [[ "$(conf_get POWEROFF_WHEN_DONE yes)" == "yes" && -z "${MEDOSMOTR_NO_REBOOT:-}" ]]; then
        sleep 10 # чтобы последнюю строку успели прочитать с экрана
        systemctl poweroff
    fi
    exit 0
}

# ------------------------------------------------------------------ ход

main() {
    if [[ $EUID -ne 0 ]]; then
        echo "Запустите от root: sudo bash $0" >&2
        exit 1
    fi
    if on_internal; then
        echo "Система уже работает из встроенной памяти — установка с карты не нужна."
        exit 0
    fi
    [[ -f "$CONF" ]] || fail "рядом со сценарием нет файла card.conf"
    say "Установка терминала с карты. Плата: $(tr -d '\0' </proc/device-tree/model 2>/dev/null || echo неизвестна); память $(awk '/MemTotal/ {printf "%.1f ГБ", $2/1048576}' /proc/meminfo); файл описания платы: $(dtb_current)."
    stage_dtb
    stage_time
    stage_install
    stage_configure
    stage_access
    stage_check
    if [[ "$(conf_get TO_INTERNAL no)" == "yes" ]]; then
        # Сюда управление возвращается, только если перенос пропущен: причина уже названа.
        stage_transfer
        stage_start
        say "ГОТОВО: терминал работает с карты. Перенос во встроенную память не выполнялся — причина в строках выше."
    else
        stage_start
        say "ГОТОВО: терминал работает с карты. Чтобы перенести систему во встроенную память, задайте TO_INTERNAL=yes в card.conf и перезагрузите приставку."
    fi
    sync
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
    main "$@"
fi
