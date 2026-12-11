#!/usr/bin/env bash
# Резервная копия сервера медосмотров: база данных и файлы осмотров (видео, фото).
#
#   sudo deploy/server/backup.sh
#
# Запускается раз в сутки службой medosmotr-backup.timer. Каждая копия — отдельная папка
# $BACKUP_DIR/ГГГГММДД-ЧЧММСС: db.dump (pg_dump), media/ (файлы), INFO и SHA256.
# Файлы осмотров не меняются после записи, поэтому в новой копии они — жёсткие ссылки на
# предыдущую: место занимают только новые. Копии старше KEEP_DAYS суток удаляются.
#
# После копирования запускается сверка базы и файлов (medosmotr-server verify). Если она
# нашла расхождения или копия не удалась, сценарий завершается с ошибкой — это видно в
# «systemctl --failed» и в журнале службы.
#
# Настройки — переменные окружения (или /etc/medosmotr/backup.env для службы):
#   BACKUP_DIR   куда складывать копии               (/var/backups/medosmotr)
#   KEEP_DAYS    сколько суток хранить               (14)
#   COMPOSE_DIR  папка с docker-compose.yml          (папка этого сценария)
#   PG_DSN       адрес базы для установки без Docker: postgresql://user@host:5432/medosmotr
#                (пароль — в ~/.pgpass, не в этой строке)
#   MEDIA_DIR    папка с файлами осмотров для установки без Docker
#   VERIFY_CMD   команда сверки; пустая строка — не сверять
#
# Копии содержат персональные данные и сведения о здоровье: храните их в России, на
# зашифрованном носителе, с тем же ограничением доступа, что и сам сервер.
set -euo pipefail

BACKUP_DIR=${BACKUP_DIR:-/var/backups/medosmotr}
KEEP_DAYS=${KEEP_DAYS:-14}
COMPOSE_DIR=${COMPOSE_DIR:-$(dirname "$(readlink -f "$0")")}
PG_DSN=${PG_DSN:-}
MEDIA_DIR=${MEDIA_DIR:-}

compose() { docker compose --project-directory "$COMPOSE_DIR" "$@"; }
say() { echo "$(date '+%F %T') $*"; }

if [[ -z ${VERIFY_CMD+x} ]]; then
    if [[ -n $PG_DSN ]]; then
        VERIFY_CMD="medosmotr-server verify --days 2"
    else
        VERIFY_CMD="docker compose --project-directory $COMPOSE_DIR exec -T app medosmotr-server verify --days 2"
    fi
fi

command -v rsync >/dev/null || { echo "Нужен rsync (apt install rsync)" >&2; exit 2; }
umask 077
mkdir -p "$BACKUP_DIR"

# Две копии одновременно не делаем.
exec 9>"$BACKUP_DIR/.lock"
flock -n 9 || { echo "Копирование уже идёт" >&2; exit 3; }

stamp=$(date '+%Y%m%d-%H%M%S')
work="$BACKUP_DIR/$stamp.partial"
rm -rf "$work"
mkdir -p "$work"
trap 'rm -rf "$work"' EXIT

# 1. База. Сначала база, потом файлы: тогда у каждой записи о файле в копии базы есть сам файл.
say "база данных"
if [[ -n $PG_DSN ]]; then
    pg_dump --format=custom --no-owner --file="$work/db.dump" "$PG_DSN"
    pg_restore --list "$work/db.dump" >/dev/null
else
    compose exec -T db pg_dump -U medosmotr --format=custom --no-owner medosmotr >"$work/db.dump"
    compose exec -T db pg_restore --list <"$work/db.dump" >/dev/null
fi
[[ -s $work/db.dump ]] || { echo "Копия базы пуста" >&2; exit 4; }

# 2. Файлы осмотров.
if [[ -z $MEDIA_DIR ]]; then
    # Где на диске сервера лежит том, подключённый к приложению как /var/lib/medosmotr/media.
    app=$(compose ps -aq app | head -1)
    [[ -n $app ]] || { echo "Не нашёл контейнер приложения: задайте MEDIA_DIR" >&2; exit 5; }
    MEDIA_DIR=$(docker inspect --format \
        '{{ range .Mounts }}{{ if eq .Destination "/var/lib/medosmotr/media" }}{{ .Source }}{{ end }}{{ end }}' "$app")
fi
[[ -d $MEDIA_DIR ]] || { echo "Нет папки с файлами осмотров: $MEDIA_DIR" >&2; exit 5; }
say "файлы осмотров из $MEDIA_DIR"
link=()
if [[ -d $BACKUP_DIR/latest/media ]]; then
    link=(--link-dest="$(readlink -f "$BACKUP_DIR/latest")/media")
fi
rsync -a "${link[@]}" "$MEDIA_DIR/" "$work/media/"

# 3. Опись.
(cd "$work" && sha256sum db.dump >SHA256)
{
    echo "created=$(date --iso-8601=seconds)"
    echo "db_bytes=$(stat -c %s "$work/db.dump")"
    echo "media_files=$(find "$work/media" -type f | wc -l)"
    echo "media_bytes=$(du -sb "$work/media" | cut -f1)"
} >"$work/INFO"

mv "$work" "$BACKUP_DIR/$stamp"
trap - EXIT
ln -sfn "$stamp" "$BACKUP_DIR/latest"
say "копия готова: $BACKUP_DIR/$stamp ($(tr '\n' ' ' <"$BACKUP_DIR/$stamp/INFO"))"

# 4. Старые копии. Последнюю не трогаем никогда.
find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '20*' ! -name "$stamp" -mtime "+$KEEP_DAYS" -print0 |
    while IFS= read -r -d '' old; do
        say "удаляю старую копию $old"
        rm -rf "$old"
    done

# 5. Сверка работающей базы и файлов.
if [[ -n $VERIFY_CMD ]]; then
    say "сверка: $VERIFY_CMD"
    if $VERIFY_CMD >"$BACKUP_DIR/$stamp/VERIFY" 2>&1; then
        say "сверка: расхождений нет"
    else
        cat "$BACKUP_DIR/$stamp/VERIFY" >&2
        echo "Сверка нашла расхождения — см. выше. Копия при этом сделана." >&2
        exit 6
    fi
fi
