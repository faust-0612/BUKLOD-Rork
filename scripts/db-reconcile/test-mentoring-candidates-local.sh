#!/usr/bin/env bash
# Rollback-only local SQL installation and smoke test. Never run against production.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
if [ "${BUKLOD_MENTORING_DISPOSABLE_LOCAL:-}" != "1" ]; then
  echo "Refusing: use a disposable local Supabase DB and set BUKLOD_MENTORING_DISPOSABLE_LOCAL=1." >&2
  exit 2
fi
command -v psql >/dev/null || { echo "psql required" >&2; exit 2; }
command -v supabase >/dev/null || { echo "Local Supabase CLI required" >&2; exit 2; }
# Explicit loopback only, no remote DSN, no linked-project operation, no db reset.
supabase status >/dev/null 2>&1 || { echo "Start the local Supabase stack first." >&2; exit 2; }
unset PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGSERVICE PGSERVICEFILE PGOPTIONS PGSSLMODE PGTARGETSESSIONATTRS PGCONNECT_TIMEOUT
export PGCONNECT_TIMEOUT=5
export PGPASSWORD="${BUKLOD_LOCAL_POSTGRES_PASSWORD:-postgres}"
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
candidate_dir="scripts/db-reconcile"
files=(
 mentoring_commitment_candidate.sql
 mentoring_timed_sessions_candidate.sql
 mentoring_assessment_verification_candidate.sql
 mentoring_exemption_candidate.sql
 mentoring_assessment_gate_candidate.sql
 mentoring_session_reward_consumer_candidate.sql
 mentoring_accountability_candidate.sql
 mentoring_mentee_progress_candidate.sql
 mentoring_activity_share_candidate.sql
 mentoring_extended_reward_consumer_candidate.sql
 mentoring_publication_queue_candidate.sql
 mentoring_admin_faith_monthly_candidate.sql
 mentoring_finalization_worker_candidate.sql
 mentoring_mentee_reminder_candidate.sql
 mentoring_reward_dispatch_candidate.sql
 mentoring_photo_worker_candidate.sql
)
{
 echo 'begin;'
 echo "set local lock_timeout='5s';"
 echo "set local statement_timeout='60s';"
 echo 'set local check_function_bodies=on;'
 # Guard against accidentally targeting a DB that already has these candidates.
 cat <<'SQL'
do $preflight$
begin
 if current_database() <> 'postgres' or to_regclass('auth.users') is null or to_regclass('storage.objects') is null or to_regclass('public.buklod_scopes') is null then raise exception 'Local reconciled BUKLOD schema required'; end if;
 if to_regclass('private.buklod_mentor_timed_sessions_v1') is not null or to_regclass('private.buklod_mentoring_commitment_v1') is not null then raise exception 'Candidates already present; use a clean disposable local schema'; end if;
end; $preflight$;
SQL
 for f in "${files[@]}"; do
   test -s "$candidate_dir/$f"
   printf '\n-- Applying %s in rollback-only transaction\n' "$f"
   # Candidate transaction wrappers are exact standalone lines. All bodies stay unchanged.
   sed -E '/^[[:space:]]*(begin|commit);[[:space:]]*$/Id' "$candidate_dir/$f"
   printf '\n'
 done
 cat "$candidate_dir/mentoring_candidates_local_assertions.sql"
 echo 'rollback;'
} > "$tmp"
psql -X -w -h 127.0.0.1 -p 54322 -U postgres -d postgres -v ON_ERROR_STOP=1 -f "$tmp"
echo 'MENTORING_LOCAL_SQL_ROLLBACK_SMOKE_PASS (no committed changes)'
