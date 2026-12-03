#!/usr/bin/env bash
# No cloud connections, callbacks, real ads or cash. PG17 disposable synthetic fixture.
set -Eeuo pipefail
cd "$(git rev-parse --show-toplevel)"
test "$(git rev-parse HEAD)" = "${1:?Exact candidate required}"
test "$(id -u)" -ne 0
PG_BIN="${PG17_BIN:-/usr/lib/postgresql/17/bin}"
for bin in initdb pg_ctl psql; do test -x "$PG_BIN/$bin"; done
"$PG_BIN/psql" --version | grep -E 'PostgreSQL\) 17\.'
umask 077
QA="$(mktemp -d /tmp/buklod-rank-revenue-qa.XXXXXXXX)"
mkdir "$QA/socket"
cleanup(){ "$PG_BIN/pg_ctl" -D "$QA/data" -m fast stop >/dev/null 2>&1 || true; rm -rf -- "$QA"; }
trap cleanup EXIT
"$PG_BIN/initdb" -D "$QA/data" --auth=trust --no-locale -U postgres >/dev/null
"$PG_BIN/pg_ctl" -D "$QA/data" -l "$QA/postgres.log" -o "-c listen_addresses='' -c unix_socket_directories=$QA/socket -p 55439" -w start
qa_sql(){ env -i PATH=/usr/bin:/bin HOME="$QA" "$PG_BIN/psql" -X -w -P pager=off -h "$QA/socket" -p 55439 -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
qa_sql -Atc "select case when inet_server_addr() is null then 'PRIVATE_SOCKET_ONLY' else 'UNSAFE' end" | grep -Fx PRIVATE_SOCKET_ONLY
for file in \
 tests/fixtures/rank-revenue-postgres17-20261129.sql \
 supabase/drafts/buklod_rank_bonus_ledger_and_reminders_v1.sql \
 supabase/drafts/buklod_rank_bonus_verified_redemption_v1.sql \
 supabase/drafts/buklod_rank_bonus_scheduler_v1.sql \
 supabase/tests/candidates/buklod_revenue_balances_v1.sql \
 supabase/tests/candidates/buklod_revenue_preview_v1.sql \
 tests/fixtures/rank-revenue-postgres17-verification-20261129.sql; do
 qa_sql -f "$file"
done
echo 'RANK_REVENUE_FIXTURE_PASS (not live provider, owner notification or activation approval)'
