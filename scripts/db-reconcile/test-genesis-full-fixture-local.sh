#!/usr/bin/env bash
# Socket-only disposable clusters; fixture data only; no remote endpoint.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
unset PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGSERVICE PGSERVICEFILE PGOPTIONS PGPASSWORD PGSSLMODE PGTARGETSESSIONATTRS PGCONNECT_TIMEOUT
bin="$(find /usr/lib/postgresql -path '*/bin/initdb' -print 2>/dev/null | sort -V | tail -1 | xargs -r dirname)"
test -x "$bin/initdb"
tmp="$(mktemp -d)"
runner=()
if [ "$(id -u)" = 0 ]; then chown postgres:postgres "$tmp"; runner=(runuser -u postgres --); fi
cleanup() { "${runner[@]}" "$bin/pg_ctl" -D "$tmp/db" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT
"${runner[@]}" "$bin/initdb" -D "$tmp/db" -U postgres -A trust --no-locale >/dev/null
"${runner[@]}" "$bin/pg_ctl" -D "$tmp/db" -l "$tmp/log" -o "-k $tmp -p 55449 -c listen_addresses=''" -w start >/dev/null
qa_sql() { "$bin/psql" -X -w -h "$tmp" -p 55449 -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
qa_sql -Atc "select case when inet_server_addr() is null then 'PRIVATE_SOCKET_ONLY' else 'UNSAFE' end" | grep -Fx PRIVATE_SOCKET_ONLY
case "${1:?specify abaka, tracker, mentoring, or mentoring-scheduler}" in
 abaka)
  for f in tests/fixtures/abaka-doctrine-postgres17-20261126.sql supabase/migrations/20260902095300_show_faith_abc_points_v1.sql supabase/migrations/20261124005500_abaka_continuing_doctrine_rewards.sql supabase/migrations/20261124020500_abaka_doctrine_admin_authoring.sql supabase/tests/abaka_doctrine_rewards_security_20261124.sql supabase/tests/abaka_doctrine_admin_authoring_20261124.sql supabase/tests/abaka_doctrine_behavior_isolated_20261126.sql; do qa_sql -f "$f";done
  echo ABAKA_FULL_FIXTURE_QA_PASS;;
 tracker)
  for f in tests/fixtures/action-tracker-disposable-20261201.sql supabase/migrations/20261201135900_buklod_action_tracker_v1.sql supabase/tests/buklod_action_tracker_behavior_20261201.sql; do qa_sql -f "$f";done
  echo TRACKER_FULL_FIXTURE_QA_PASS;;
 mentoring|mentoring-scheduler)
  qa_sql -f tests/fixtures/mentoring-schema-contract-20261203.sql
  {
   echo 'begin;'
   echo "set local statement_timeout='60s';"
   echo "set local check_function_bodies=on;"
   for suffix in commitment timed_sessions assessment_verification exemption assessment_gate session_reward_consumer accountability mentee_progress activity_share extended_reward_consumer publication_queue admin_faith_monthly finalization_worker mentee_reminder reward_dispatch photo_worker; do
    printf '\n-- Candidate %s\n' "$suffix"
    sed -E '/^[[:space:]]*(begin|commit);[[:space:]]*$/Id' "scripts/db-reconcile/mentoring_${suffix}_candidate.sql"
   done
   cat scripts/db-reconcile/mentoring_candidates_local_assertions.sql
   if [ "$1" = mentoring-scheduler ]; then
    echo 'commit;'
   else
    echo 'rollback;'
   fi
  } > "$tmp/candidates.sql"
  qa_sql -f "$tmp/candidates.sql"
  echo MENTORING_SCHEMA_CONTRACT_SMOKE_PASS
  if [ "$1" = mentoring-scheduler ]; then
   qa_sql -f scripts/db-reconcile/mentoring_integrity_hold_candidate.sql
   qa_sql -f scripts/db-reconcile/mentoring_progressive_integrity_candidate.sql
   qa_sql -c "select proname, md5(pg_get_functiondef(oid)) as fingerprint from pg_proc
              where pronamespace='public'::regnamespace and proname in (
                'buklod_dispatch_mentee_reminders_v1','buklod_reconcile_mentor_accountability_batch_v1',
                'buklod_finalize_mentoring_batch_v1','buklod_dispatch_mentoring_rewards_v1'
              ) order by proname"
   qa_sql -f tests/fixtures/mentoring_scheduler_registration_pg.sql
   candidate=scripts/db-reconcile/mentoring_enable_registered_schedulers_candidate.sql
   if qa_sql -f "$candidate" >"$tmp/rejection.log" 2>&1; then
    echo 'Expected disabled worker cutovers to reject scheduler activation' >&2
    exit 1
   fi
   grep -F 'Mentoring scheduler requires its verified worker cutover' "$tmp/rejection.log"
   qa_sql -Atc 'select count(*) from cron.job where active' | grep -Fx 0
   cutovers=scripts/db-reconcile/mentoring_initial_worker_cutovers_candidate.sql
   qa_sql -c 'update cron.job set active=true where jobid=4'
   if qa_sql -f "$cutovers" >"$tmp/rejection.log" 2>&1; then
    echo 'Expected active job to reject initial mentoring cutover' >&2
    exit 1
   fi
   grep -F 'Mentoring cutover requires four registered, paused jobs' "$tmp/rejection.log"
   qa_sql -c 'update cron.job set active=false where jobid=4;
             update private.buklod_mentoring_extended_reward_cutover_v1 set activated_at=now() where singleton;'
   if qa_sql -f "$cutovers" >"$tmp/rejection.log" 2>&1; then
    echo 'Expected prior activation history to reject initial mentoring cutover' >&2
    exit 1
   fi
   grep -F 'Mentoring cutover is not in initial standby' "$tmp/rejection.log"
   qa_sql -Atc 'select not enabled from private.buklod_mentoring_entry_cutover_v1 where singleton' | grep -Fx t
   qa_sql -c 'update private.buklod_mentoring_extended_reward_cutover_v1 set activated_at=null where singleton'
   qa_sql -f "$cutovers"
   qa_sql -Atc 'select count(*) from cron.job where active' | grep -Fx 0
   qa_sql -Atc 'select (select activated_at from private.buklod_mentoring_assessment_cutover_v1 where singleton) =
                       (select activated_at from private.buklod_timed_reward_cutover_v1 where singleton)' | grep -Fx t
   qa_sql -c "update cron.job set schedule='* * * * *' where jobname='buklod-mentor-reward-dispatch-v1'"
   if qa_sql -f "$candidate" >"$tmp/rejection.log" 2>&1; then
    echo 'Expected registration drift to reject scheduler activation' >&2
    exit 1
   fi
   grep -F 'Mentoring scheduler differs from the reviewed standby registration' "$tmp/rejection.log"
   qa_sql -Atc 'select count(*) from cron.job where active' | grep -Fx 0
   qa_sql -c "update cron.job set schedule='4-59/5 * * * *' where jobname='buklod-mentor-reward-dispatch-v1'"
   qa_sql -f "$candidate"
   qa_sql -Atc 'select count(*) from cron.job where active' | grep -Fx 4
   echo MENTORING_SCHEDULER_ACTIVATION_FIXTURE_PASS
  fi;;
 *) exit 2;;
esac
