#!/bin/sh
# Run from any directory. Keep other Docker projects on their existing context.
set -eu
cd "$(dirname "$0")"
context=${DOCKER_CONTEXT:-colima}
if [ "$context" = colima ] && ! docker --context colima info >/dev/null 2>&1; then
    colima start --activate=false
fi
node prepare.mjs
docker --context "$context" compose up --build -d
for attempt in $(seq 1 90); do
    if curl -fsS --max-time 2 http://localhost:8787/ping 2>/dev/null | grep -q pong &&
       curl -fsS --max-time 2 http://localhost:8787/hoonr/garden.tmj >/dev/null 2>&1; then
        echo 'Hoonr HQ is ready at http://localhost:8787/'
        exit 0
    fi
    sleep 1
done
docker --context "$context" compose ps
echo 'The office did not become ready. Check the Compose logs.' >&2
exit 1
