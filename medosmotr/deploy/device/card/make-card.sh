#!/usr/bin/env bash
# Готовит образ карты памяти, с которой терминал ставится на приставку сам.
# Запускать на компьютере с Linux (годится и WSL в Windows) от root, из папки medosmotr:
#
#   sudo deploy/device/card/make-card.sh \
#        --image Armbian_..._amlogic_s905x3_noble_....img.gz \
#        --conf card.conf --out medosmotr-card.img
#
# Что делает с образом Armbian (сборка ophub для Amlogic S905X3):
#   1. увеличивает раздел системы, чтобы поместились пакеты терминала;
#   2. кладёт на первый раздел папку medosmotr: программу, card.conf, setup.sh и
#      пакеты Python для терминала (папка wheels) — приставке не нужен доступ к pypi.org.
#      Пакеты скачивает этот компьютер: нужны python3 с pip и интернет; не получится —
#      приставка скачает их сама. Отключить: --no-wheels;
#   3. вписывает в uEnv.txt файл описания платы, если он задан в card.conf (при DTB=auto
#      файл подберёт сама установка на приставке);
#   4. включает в системе службу, которая при загрузке с карты запускает setup.sh.
# Готовый файл записывается на карту microSD (от 8 ГБ) программой balenaEtcher, Rufus
# или командой dd.
#
# Без образа — только папка для ручной установки (её копируют на первый раздел карты,
# записанной обычным образом Armbian, и запускают на приставке setup.sh):
#
#   deploy/device/card/make-card.sh --folder ./medosmotr-card-folder --conf card.conf
#
# С папкой пакеты Python кладутся, только если назвать версию Python в системе приставки:
# --python-version 3.12 (из образа версия берётся сама).
#
# НА НАСТОЯЩЕМ ОБРАЗЕ ARMBIAN НЕ ПРОВЕРЯЛОСЬ: проверено на образе с той же разметкой,
# собранном из Ubuntu 24.04 для симулятора платы (tools/boxsim).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SOURCE="$(cd "$HERE/../../.." && pwd)" # папка medosmotr
IMAGE="" OUT="" CONF="" FOLDER="" GROW_MB=2048 PYVER="" WHEELS=yes
export PIP_DISABLE_PIP_VERSION_CHECK=1

usage() {
    sed -n '2,30p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
    exit "${1:-0}"
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        --image) IMAGE="$2" && shift 2 ;;
        --out) OUT="$2" && shift 2 ;;
        --conf) CONF="$2" && shift 2 ;;
        --folder) FOLDER="$2" && shift 2 ;;
        --grow-mb) GROW_MB="$2" && shift 2 ;;
        --python-version) PYVER="$2" && shift 2 ;;
        --no-wheels) WHEELS=no && shift ;;
        -h | --help) usage 0 ;;
        *) echo "Неизвестный параметр: $1" >&2 && usage 2 ;;
    esac
done
[[ -n "$CONF" && -f "$CONF" ]] || { echo "Нужен файл настроек: --conf card.conf (образец — card.conf.example)" >&2 && exit 2; }
[[ -n "$FOLDER" || (-n "$IMAGE" && -n "$OUT") ]] || usage 2

# Значение из card.conf — тем же правилом, что и setup.sh.
conf_get() {
    local line
    line="$(grep -E "^[[:space:]]*$1=" "$CONF" | tail -n1 | tr -d '\r')"
    line="${line#*=}"
    sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//; s/^"(.*)"$/\1/' <<<"$line"
}

# Пакеты Python для терминала — на карту, под процессор приставки (aarch64) и версию
# Python её системы. Не получилось — не беда: приставка скачает их сама, если у неё есть
# доступ к pypi.org.
fill_wheels() {
    local dir="$1/wheels" python="${PYTHON:-python3}" own
    [[ "$WHEELS" == yes ]] || return 0
    if [[ ! "$PYVER" =~ ^3\.[0-9]+$ ]]; then
        echo "   пакеты Python на карту не кладутся: не названа версия Python в системе приставки (--python-version 3.12)"
        return 0
    fi
    if ! "$python" -m pip --version >/dev/null 2>&1; then
        echo "!! Пакеты Python на карту не положены: на этом компьютере нет pip ($python -m pip). Приставка скачает их сама."
        return 0
    fi
    rm -rf "$dir"
    mkdir -p "$dir"
    if "$python" -m pip wheel --quiet --no-deps --wheel-dir "$dir" "$SOURCE/device" &&
        own="$(find "$dir" -maxdepth 1 -name 'medosmotr_device-*.whl' | head -n1)" && [[ -n "$own" ]] &&
        "$python" -m pip download --quiet --dest "$dir" --only-binary=:all: \
            --platform manylinux2014_aarch64 --platform manylinux_2_17_aarch64 --platform manylinux_2_28_aarch64 \
            --python-version "$PYVER" --implementation cp "${own}[ble,i2c,serial]"; then
        # Что нужно только старым версиям Python: pip на компьютере судит о них по своей версии.
        "$python" -m pip download --quiet --dest "$dir" --only-binary=:all: --no-deps \
            --platform manylinux2014_aarch64 --python-version "$PYVER" --implementation cp \
            tomli async-timeout typing-extensions exceptiongroup >/dev/null 2>&1 || true
        echo "$PYVER" >"$dir/python-version"
        echo "   пакеты Python $PYVER для приставки: $(find "$dir" -name '*.whl' | wc -l) шт., $(du -sh "$dir" | cut -f1)"
    else
        rm -rf "$dir"
        echo "!! Пакеты Python на карту не положены (нет доступа к pypi.org?). Приставка скачает их сама."
    fi
}

# Папка medosmotr для первого раздела карты: программа, настройки, сценарий установки.
fill_folder() {
    local target="$1"
    mkdir -p "$target"
    # В архив идёт только то, что нужно терминалу: пакет программы и файлы установки.
    tar -czf "$target/medosmotr.tar.gz" -C "$SOURCE/.." \
        --exclude='__pycache__' --exclude='*.pyc' --exclude='*.egg-info' --exclude='build' \
        --transform "s|^$(basename "$SOURCE")/|medosmotr/|" \
        "$(basename "$SOURCE")/device" "$(basename "$SOURCE")/deploy/device"
    sha256sum "$target/medosmotr.tar.gz" | cut -c1-16 >"$target/build-id"
    cp "$HERE/setup.sh" "$target/setup.sh"
    cp "$CONF" "$target/card.conf"
    cp "$HERE/medosmotr-card.service" "$target/medosmotr-card.service"
    fill_wheels "$target"
}

if [[ -n "$FOLDER" ]]; then
    fill_folder "$FOLDER"
    echo "Папка готова: $FOLDER (сборка $(cat "$FOLDER/build-id"))."
    echo "Скопируйте её на первый раздел карты под именем medosmotr и на приставке выполните:"
    echo "  sudo bash /boot/medosmotr/setup.sh"
    exit 0
fi

[[ $EUID -eq 0 ]] || { echo "Образ правится через подключение разделов — запустите от root: sudo $0 ..." >&2 && exit 1; }
for tool in losetup partx sfdisk e2fsck resize2fs mount mcopy; do
    command -v "$tool" >/dev/null || { echo "Не найдена программа $tool (пакеты util-linux, fdisk, e2fsprogs, mtools)" >&2 && exit 1; }
done
[[ -f "$IMAGE" ]] || { echo "Нет файла образа: $IMAGE" >&2 && exit 1; }

echo "== Копия образа"
case "$IMAGE" in
    *.gz) gzip -dc "$IMAGE" >"$OUT" ;;
    *.xz) xz -dc "$IMAGE" >"$OUT" ;;
    *) cp --sparse=always "$IMAGE" "$OUT" ;;
esac

ROOT_PART="" ROOT_MNT="" STAGE=""
cleanup() {
    [[ -n "$ROOT_MNT" ]] && mountpoint -q "$ROOT_MNT" && umount "$ROOT_MNT"
    [[ -n "$ROOT_PART" ]] && losetup -d "$ROOT_PART" 2>/dev/null
    [[ -n "$ROOT_MNT" ]] && rmdir "$ROOT_MNT" 2>/dev/null
    [[ -n "$STAGE" ]] && rm -rf "$STAGE"
    return 0
}
trap cleanup EXIT

# Начало и размер раздела образа в байтах.
part_geometry() {
    local start size
    read -r start size < <(partx -g -b -o START,SIZE --nr "$1" "$OUT")
    [[ -n "$start" && -n "$size" ]] || return 1
    echo "$((start * 512)) $size"
}

echo "== Раздел системы: +${GROW_MB} МБ под пакеты терминала"
if [[ "$GROW_MB" -gt 0 ]]; then
    truncate -s "+${GROW_MB}M" "$OUT"
    # Второй раздел растягивается до конца файла.
    echo ", +" | sfdisk --no-reread -N 2 "$OUT" >/dev/null
fi
if ! { read -r BOOT_START _ < <(part_geometry 1) && read -r ROOT_START ROOT_SIZE < <(part_geometry 2); }; then
    echo "В образе не найдены два раздела — это не образ Armbian для приставки" >&2
    exit 1
fi
# Первый раздел (FAT) правится утилитами mtools прямо в файле образа, второй (система)
# подключается по смещению: так не нужны ни узлы разделов /dev/loopNpM, ни поддержка FAT
# в ядре — их нет в контейнерах и в части установок WSL.
export MTOOLS_SKIP_CHECK=1
BOOT="${OUT}@@${BOOT_START}"
ROOT_PART="$(losetup -f --show -o "$ROOT_START" --sizelimit "$ROOT_SIZE" "$OUT")"
ROOT_FS="$(blkid -o value -s TYPE "$ROOT_PART")"
if [[ "$GROW_MB" -gt 0 ]]; then
    if [[ "$ROOT_FS" == "ext4" ]]; then
        e2fsck -fy "$ROOT_PART" >/dev/null || true
        resize2fs "$ROOT_PART" >/dev/null
    else
        echo "!! Раздел системы — $ROOT_FS, не ext4: место добавлено, но файловая система не растянута"
    fi
fi

ROOT_MNT="$(mktemp -d)" STAGE="$(mktemp -d)"
mount "$ROOT_PART" "$ROOT_MNT"

echo "== Папка medosmotr на первом разделе"
# Версия Python в системе образа: под неё подбираются пакеты для карты.
if [[ -z "$PYVER" && "$(readlink "$ROOT_MNT/usr/bin/python3" 2>/dev/null)" =~ ^python(3\.[0-9]+)$ ]]; then
    PYVER="${BASH_REMATCH[1]}"
fi
fill_folder "$STAGE/medosmotr"
mdeltree -i "$BOOT" ::medosmotr 2>/dev/null || true
mcopy -s -i "$BOOT" "$STAGE/medosmotr" ::

echo "== Настройки загрузки: файл описания платы и видеорежим"
dtb_in_image() {
    mdir -i "$BOOT" "::dtb/amlogic/$1" >/dev/null 2>&1
}
if mcopy -n -i "$BOOT" ::uEnv.txt "$STAGE/uEnv.txt" 2>/dev/null; then
    WANT="$(conf_get DTB)"
    if [[ -z "$WANT" || "$WANT" == "auto" ]]; then
        echo "   файл описания платы подберёт приставка; первая загрузка — с файлом образа: $(grep '^FDT=' "$STAGE/uEnv.txt")"
    elif dtb_in_image "$WANT"; then
        sed -i -E "s|^FDT=.*|FDT=/dtb/amlogic/$WANT|" "$STAGE/uEnv.txt"
        echo "   в uEnv.txt вписан $WANT"
    else
        echo "Файла описания платы $WANT в образе нет (папка dtb/amlogic первого раздела)." >&2
        exit 1
    fi
    # Образ задаёт видеорежим принудительно (параметр video= в строке APPEND). Экран,
    # который такой режим не показывает, останется тёмным — тогда режим берут у экрана.
    VIDEO="$(conf_get VIDEO)"
    case "$VIDEO" in
        "" | keep) ;;
        auto)
            sed -i -E '/^APPEND=/ s/[[:space:]]+video=[^[:space:]]+//g' "$STAGE/uEnv.txt"
            echo "   видеорежим: как сообщает экран (параметр video= убран)"
            ;;
        *)
            [[ "$VIDEO" =~ ^[0-9]+x[0-9]+(@[0-9]+)?$ ]] || { echo "VIDEO в card.conf: keep, auto или режим вида 800x480@60" >&2 && exit 1; }
            sed -i -E '/^APPEND=/ s/[[:space:]]+video=[^[:space:]]+//g' "$STAGE/uEnv.txt"
            sed -i -E "/^APPEND=/ s/[[:space:]]*\$/ video=HDMI-A-1:${VIDEO}/" "$STAGE/uEnv.txt"
            echo "   видеорежим: $VIDEO"
            ;;
    esac
    mcopy -o -i "$BOOT" "$STAGE/uEnv.txt" ::uEnv.txt
else
    echo "!! На первом разделе нет uEnv.txt — похоже, это не образ для приставки на Amlogic"
fi

echo "== Служба установки в системе"
install -m 0644 "$HERE/medosmotr-card.service" "$ROOT_MNT/etc/systemd/system/medosmotr-card.service"
install -d "$ROOT_MNT/etc/systemd/system/multi-user.target.wants"
ln -sf ../medosmotr-card.service "$ROOT_MNT/etc/systemd/system/multi-user.target.wants/medosmotr-card.service"

BUILD="$(cat "$STAGE/medosmotr/build-id")"
sync
cleanup
trap - EXIT

echo
echo "Образ карты готов: $OUT ($(du -h --apparent-size "$OUT" | cut -f1), сборка $BUILD)."
echo "Дальше:"
echo "  1. запишите его на карту microSD от 8 ГБ (balenaEtcher, Rufus или dd);"
echo "  2. подключите к приставке экран и кабель сети, вставьте карту;"
echo "  3. запустите приставку с карты (см. docs/hardware.md, «Установка с одной карты»);"
echo "  4. установка идёт сама; её журнал — файл medosmotr/setup.log на первом разделе карты."
