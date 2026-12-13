#!/usr/bin/env bash
# No shared DB, no network, no downloaded dependencies.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
expected="${1:?Pass the exact expected candidate SHA}"
test "$(git rev-parse HEAD)" = "$expected"
test "$(id -u)" -ne 0 || { echo 'Run as a normal user'; exit 2; }
PG_BIN="${PG17_BIN:-/usr/lib/postgresql/17/bin}"
for bin in initdb pg_ctl psql; do test -x "$PG_BIN/$bin" || { echo "Missing $PG_BIN/$bin"; exit 2; }; done
"$PG_BIN/psql" --version | grep -E 'PostgreSQL\) 17\.'
umask 077
QA="$(mktemp -d /tmp/buklod-antifarm-qa.XXXXXXXX)"
mkdir "$QA/socket"
cleanup() { "$PG_BIN/pg_ctl" -D "$QA/data" -m fast stop >/dev/null 2>&1 || true; rm -rf -- "$QA"; }
trap cleanup EXIT
"$PG_BIN/initdb" -D "$QA/data" --auth=trust --no-locale -U postgres >/dev/null
"$PG_BIN/pg_ctl" -D "$QA/data" -l "$QA/postgres.log" -o "-c listen_addresses='' -c unix_socket_directories=$QA/socket -p 55439" -w start
qa_sql() { env -i PATH=/usr/bin:/bin HOME="$QA" "$PG_BIN/psql" -X -w -h "$QA/socket" -p 55439 -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
qa_sql -Atc "select case when inet_server_addr() is null then 'PRIVATE_SOCKET_ONLY' else 'UNSAFE' end" | grep -Fx PRIVATE_SOCKET_ONLY
qa_sql -f tests/fixtures/point-antifarming-postgres17-20261129.sql
qa_sql -1 -f supabase/migrations/20261129100000_buklod_comment_budget_internal_rpc_hardening.sql
qa_sql -1 -f supabase/migrations/20261129130620_buklod_p0_internal_reward_rpc_acl_lockdown.sql
qa_sql -f tests/fixtures/point-antifarming-postgres17-verification-20261129.sql
echo 'POINT_ANTIFARMING_ISOLATED_QA_PASS (not production approval)'
