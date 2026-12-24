#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
for key in ${!TONKAGO_@}; do unset "$key"; done
work=$(mktemp -d)
export POSTGRES_PASSWORD=$(openssl rand -hex 32)
pg=$(docker run --rm -d --tmpfs /var/lib/postgresql/data -e POSTGRES_USER=tonkago -e POSTGRES_PASSWORD -e POSTGRES_DB=tonkago -p 127.0.0.1::5432 postgres:16-bookworm)
cleanup(){
 if [[ -n ${pid:-} ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" || true; fi
 if [[ -n ${mail:-} ]]; then docker stop "$mail" >/dev/null; fi
 docker stop "$pg" >/dev/null
}
trap cleanup EXIT
mail=$(docker run -d --rm -p 127.0.0.1::1025 -p 127.0.0.1::8025 axllent/mailpit:v1.34.0)
export TONKAGO_SMTP_HOST=127.0.0.1 TONKAGO_SMTP_REQUIRE_TLS=false
export TONKAGO_SMTP_PORT=$(docker port "$mail" 1025/tcp | cut -d: -f2)
export TONKAGO_SMTP_FROM=sender@example.test
export TONKAGO_MAIL_DEBUG_TO=sink@example.test
export MAILBOX="http://$(docker port "$mail" 8025/tcp)"
for i in {1..40}; do curl -fs "$MAILBOX/readyz" >/dev/null && break; sleep .25; done
curl -fs "$MAILBOX/readyz" >/dev/null
export HEADLESS_TMP="$work"
port=$(docker port "$pg" 5432/tcp)
export TONKAGO_DATABASE_URL="postgres://tonkago:$POSTGRES_PASSWORD@$port/tonkago?sslmode=disable"
unset POSTGRES_PASSWORD
export TONKAGO_DATA_DIR="$work/data" TONKAGO_ADMIN_DIST_DIR="${STUDIO_DIST:-$(realpath ../TonkaGoStudio/dist)}"
for asset in index.html plugin-ui.css plugin-ui/controls-v1.js; do test -s "$TONKAGO_ADMIN_DIST_DIR/$asset" || { echo "Missing Studio build file $asset"; exit 1; }; done
export TONKAGO_SESSION_SECRET=$(openssl rand -hex 32)
export TONKAGO_BIND_ADDR=127.0.0.1:$(python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1])')
export TONKAGO_LOG=warn
export GOWORK=off
export NEXT_TELEMETRY_DISABLED=1 NUXT_TELEMETRY_DISABLED=1
go build -o "$work/app" ./cmd/check
for i in {1..40}; do docker exec "$pg" pg_isready -h 127.0.0.1 -U tonkago >/dev/null && break; sleep 1; done
"$work/app" migrate
export TONKAGO_USER_PASSWORD=$(openssl rand -hex 24)Aa7!
"$work/app" user create admin admin@example.test Admin --admin
TONKAGO_USER_PASSWORD=$(openssl rand -hex 24)Aa7! "$work/app" user create reader reader@example.test Reader
"$work/app" user create manager manager@example.test Manager
export TONKAGO_TRUSTED_PROXIES=127.0.0.1/32
env -u TONKAGO_USER_PASSWORD "$work/app" serve &
pid=$!
for i in {1..60}; do curl -fs "http://$TONKAGO_BIND_ADDR/admin/plugin-ui.css" >/dev/null && break; sleep .25; done
curl -fsS "http://$TONKAGO_BIND_ADDR/admin/plugin-ui/controls-v1.js" >/dev/null
HEADLESS_SERVER_PID=$pid node scripts/check.mjs
