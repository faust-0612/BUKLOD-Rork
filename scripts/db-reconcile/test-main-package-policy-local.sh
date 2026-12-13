#!/usr/bin/env bash
set -euo pipefail
# Never connect to a remote database. This creates a new temporary cluster with no TCP listener.
unset PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGSERVICE PGSERVICEFILE PGOPTIONS PGPASSWORD
bin="$(find /usr/lib/postgresql -path '*/bin/initdb' -print 2>/dev/null | sort -V | tail -1 | xargs -r dirname)"
test -x "$bin/initdb"
tmp="$(mktemp -d)"
runner=()
if [ "$(id -u)" = 0 ]; then chown postgres:postgres "$tmp"; runner=(runuser -u postgres --); fi
cleanup() { "${runner[@]}" "$bin/pg_ctl" -D "$tmp/db" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT
"${runner[@]}" "$bin/initdb" -D "$tmp/db" -U postgres -A trust --no-locale >/dev/null
"${runner[@]}" "$bin/pg_ctl" -D "$tmp/db" -l "$tmp/log" -o "-k $tmp -p 55439 -c listen_addresses=''" -w start >/dev/null
for f in tests/main-package-runtime-policy-fixture.sql scripts/db-reconcile/main_package_runtime_policy_candidate.sql tests/main-package-runtime-policy-assertions.sql; do
 "$bin/psql" -X -h "$tmp" -p 55439 -U postgres -d postgres -v ON_ERROR_STOP=1 -f "$f"
done
echo MAIN_PACKAGE_POLICY_DISPOSABLE_SQL_PASS
