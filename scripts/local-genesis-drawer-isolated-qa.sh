#!/usr/bin/env bash
# Fresh local PostgreSQL 17 only; no external host, account, or storage API.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
expected="${1:?Pass the exact expected candidate SHA}"
test "$(git rev-parse HEAD)" = "$expected"
test "$(id -u)" -ne 0 || { echo 'Run as a normal user'; exit 2; }
PG_BIN="${PG17_BIN:-/usr/lib/postgresql/17/bin}"
for bin in initdb pg_ctl psql; do test -x "$PG_BIN/$bin" || { echo "Missing $PG_BIN/$bin"; exit 2; }; done
"$PG_BIN/psql" --version | grep -E 'PostgreSQL\) 17\.'
umask 077
QA="$(mktemp -d /tmp/buklod-drawer-qa.XXXXXXXX)"
mkdir "$QA/socket"
cleanup() { "$PG_BIN/pg_ctl" -D "$QA/data" -m fast stop >/dev/null 2>&1 || true; rm -rf -- "$QA"; }
trap cleanup EXIT
"$PG_BIN/initdb" -D "$QA/data" --auth=trust --no-locale -U postgres >/dev/null
"$PG_BIN/pg_ctl" -D "$QA/data" -l "$QA/postgres.log" -o "-c listen_addresses='' -c unix_socket_directories=$QA/socket -p 55441" -w start
qa_sql() { env -i PATH=/usr/bin:/bin HOME="$QA" "$PG_BIN/psql" -X -w -h "$QA/socket" -p 55441 -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
qa_sql -Atc "select case when inet_server_addr() is null then 'PRIVATE_SOCKET_ONLY' else 'UNSAFE' end" | grep -Fx PRIVATE_SOCKET_ONLY
qa_sql -f tests/fixtures/smart-drawer-disposable-20261201.sql
qa_sql -f supabase/migrations/20261201144000_smart_drawer_private_cloud.sql
qa_sql -f supabase/tests/smart_drawer_cloud_behavior_20261201.sql
echo 'SMART_DRAWER_ISOLATED_SQL_QA_PASS (not Storage API or production approval)'
