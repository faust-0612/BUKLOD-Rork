#!/usr/bin/env bash
# Local isolated PostgreSQL fixtures only. Never connects to live Supabase.
set -Eeuo pipefail
umask 077
cd "$(git rev-parse --show-toplevel)"
RC="${1:?Exact candidate SHA required}"
test "$(git rev-parse HEAD)" = "$RC"
git diff --quiet && git diff --cached --quiet || { echo "Tracked changes; abort"; exit 2; }
test "$(id -u)" -ne 0
export PG17_BIN="${PG17_BIN:-/usr/lib/postgresql/17/bin}"
for tool in initdb pg_ctl psql; do test -x "$PG17_BIN/$tool"; done
unset PGHOST PGPORT PGDATABASE PGUSER PGPASSWORD PGSERVICE PGSERVICEFILE PGOPTIONS PGHOSTADDR PGSSLMODE
ROOT="$HOME/buklod-release/genesis-206/backend-readiness-$RC"
mkdir -p "$ROOT"
failures=()
run() {
 local name="$1"; shift
 if "$@" > "$ROOT/$name.log" 2>&1; then
   echo "ISOLATED_QA_PASS=$name"
 else
   local rc=$?
   echo "ISOLATED_QA_FAIL=$name exit=$rc"
   tail -n 30 "$ROOT/$name.log"
   failures+=("$name:$rc")
 fi
}
run abaka bash scripts/local-genesis-abaka-isolated-qa.sh "$RC"
run academy bash scripts/local-genesis-academy-isolated-qa.sh "$RC"
run saliksik bash scripts/local-genesis-saliksik-isolated-qa.sh "$RC"
run point-antifarming-source node --test tests/buklod-universal-antifarming-20261129.test.mjs
run point-antifarming-postgres bash scripts/local-genesis-point-antifarming-isolated-qa.sh "$RC"
if [ "${#failures[@]}" -ne 0 ]; then printf 'HELD_BACKEND_QA_FAILED %s\n' "${failures[@]}"; exit 1; fi
echo "HELD_BACKEND_FIXTURES_PASS (not activation approval; worker and full-schema QA still required)"
echo "LOGS=$ROOT"
echo "NO_REMOTE_DATABASE_OR_OTA_MUTATION"
