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
for f in tests/genesis-backend-contract-fixture.sql supabase/migrations/20261124005500_abaka_continuing_doctrine_rewards.sql supabase/migrations/20261124020500_abaka_doctrine_admin_authoring.sql supabase/migrations/20261129150000_buklod_abaka_original_evidence_v2.sql supabase/migrations/20261202103000_abaka_endless_draft_worker.sql tests/genesis-abaka-db-assertions.sql supabase/migrations/20261201135900_buklod_action_tracker_v1.sql tests/genesis-action-tracker-db-assertions.sql; do
 "$bin/psql" -X -h "$tmp" -p 55439 -U postgres -d postgres -v ON_ERROR_STOP=1 -f "$f"
done
echo GENESIS_ABAKA_ACTION_TRACKER_FIXTURE_SQL_PASS
