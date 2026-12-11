#!/usr/bin/env bash
# Сторож сервера: если приложение не отвечает, перезапускает его.
#
# Docker сам поднимает контейнер, который упал (restart: unless-stopped). Но приложение
# может и зависнуть: процесс жив, а запросы не обслуживаются — такой контейнер Docker
# не трогает. Этот сценарий раз в минуту (medosmotr-healthwatch.timer) спрашивает
# приложение «ты здоров?» тем же запросом, что и проверка здоровья в образе
# (/api/health: приложение отвечает и видит базу). Три неудачи подряд с паузой в 5 секунд —
# перезапуск контейнера приложения. База и nginx не затрагиваются.
#
# Осмотры при перезапуске не теряются: терминалы держат результаты у себя и досылают,
# как только сервер вернулся (проверено: tools/reliability.py, сценарий «сервер упал»).
set -euo pipefail

COMPOSE_DIR=${COMPOSE_DIR:-$(dirname "$(readlink -f "$0")")}
TRIES=${TRIES:-3}
PAUSE=${PAUSE:-5}

compose() { docker compose --project-directory "$COMPOSE_DIR" "$@"; }

healthy() {
    compose exec -T app python -c "
import sys, urllib.request
try:
    ok = urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4).status == 200
except Exception:
    ok = False
sys.exit(0 if ok else 1)" >/dev/null 2>&1
}

for ((try = 1; try <= TRIES; try++)); do
    if healthy; then
        exit 0
    fi
    [[ $try -lt $TRIES ]] && sleep "$PAUSE"
done

echo "приложение не отвечает ($TRIES попытки подряд) — перезапускаю контейнер app" >&2
# restart, а не up: если контейнера нет вовсе, это не зависание — пусть разбирается человек.
compose restart --timeout 10 app
