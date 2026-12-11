#!/usr/bin/env bash
# Восстановление сервера медосмотров из резервной копии (см. backup.sh).
#
#   sudo deploy/server/restore.sh /var/backups/medosmotr/20260115-033000 --overwrite
#
# ВНИМАНИЕ: содержимое базы и папки файлов заменяется содержимым копии. Всё, что было
# записано после копии, пропадает. Поэтому без слова --overwrite сценарий только
# показывает, что он собирается сделать.
#
# Порядок: остановить приложение → восстановить базу → вернуть файлы → запустить
# приложение → сверка (medosmotr-server verify --deep).
#
# Настройки — те же переменные, что у backup.sh: COMPOSE_DIR либо PG_DSN и MEDIA_DIR.
set -euo pipefail

copy=${1:-}
confirm=${2:-}
COMPOSE_DIR=${COMPOSE_DIR:-$(dirname "$(readlink -f "$0")")}
PG_DSN=${PG_DSN:-}
MEDIA_DIR=${MEDIA_DIR:-}

compose() { docker compose --project-directory "$COMPOSE_DIR" "$@"; }
say() { echo "$(date '+%F %T') $*"; }

[[ -n $copy && -f $copy/db.dump && -d $copy/media ]] || {
    echo "Укажите папку копии (в ней db.dump и media/): $0 /var/backups/medosmotr/<дата> --overwrite" >&2
    exit 2
}
copy=$(readlink -f "$copy")

say "проверяю копию $copy"
(cd "$copy" && sha256sum --check --quiet SHA256)
cat "$copy/INFO"

if [[ -z $MEDIA_DIR ]]; then
    app=$(compose ps -aq app | head -1)
    [[ -n $app ]] || { echo "Не нашёл контейнер приложения: задайте MEDIA_DIR" >&2; exit 5; }
    MEDIA_DIR=$(docker inspect --format \
        '{{ range .Mounts }}{{ if eq .Destination "/var/lib/medosmotr/media" }}{{ .Source }}{{ end }}{{ end }}' "$app")
fi
[[ -n $MEDIA_DIR ]] || { echo "Не нашёл папку с файлами осмотров: задайте MEDIA_DIR" >&2; exit 5; }

if [[ $confirm != --overwrite ]]; then
    echo
    echo "Будет заменено содержимое базы ${PG_DSN:-в контейнере db} и папки $MEDIA_DIR."
    echo "Чтобы выполнить, добавьте --overwrite"
    exit 0
fi

if [[ -n $PG_DSN ]]; then
    say "база данных → $PG_DSN (приложение должно быть остановлено)"
    pg_restore --clean --if-exists --no-owner --exit-on-error --dbname="$PG_DSN" "$copy/db.dump"
else
    say "останавливаю приложение"
    compose stop app
    say "база данных"
    compose exec -T db pg_restore -U medosmotr --clean --if-exists --no-owner --exit-on-error \
        --dbname=medosmotr <"$copy/db.dump"
fi

say "файлы осмотров → $MEDIA_DIR"
mkdir -p "$MEDIA_DIR"
# --delete: файлов, которых нет в копии, быть не должно — иначе сверка сочтёт их лишними.
rsync -a --delete "$copy/media/" "$MEDIA_DIR/"

if [[ -z $PG_DSN ]]; then
    # Владелец файлов внутри контейнера — пользователь приложения (uid 10001, см. Dockerfile).
    chown -R 10001:10001 "$MEDIA_DIR"
    say "запускаю приложение"
    compose start app
    say "сверка"
    compose exec -T app medosmotr-server verify --deep
else
    say "готово. Запустите приложение и выполните: medosmotr-server verify --deep"
fi
