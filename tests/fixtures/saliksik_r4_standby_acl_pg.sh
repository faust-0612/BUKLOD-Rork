#!/usr/bin/env bash
# Run in a disposable postgres:17 container with no network and a read-only checkout.
set -euo pipefail
root=$(mktemp -d)
chown postgres:postgres "$root"
runuser -u postgres -- initdb -D "$root/db" -U postgres -A trust --no-locale >/dev/null
runuser -u postgres -- pg_ctl -D "$root/db" -l "$root/log" -o "-k $root -c listen_addresses=''" -w start >/dev/null
trap 'runuser -u postgres -- pg_ctl -D "$root/db" -m immediate stop >/dev/null' EXIT
sql() { psql -X -h "$root" -U postgres -v ON_ERROR_STOP=1 "$@"; }
sql -Atc 'select inet_server_addr() is null' | grep -Fx t
for file in tests/fixtures/saliksik_pg_seed.sql supabase/migrations/{20261112221000_saliksik_private_vault_objective_mastery_r1,20261113221000_saliksik_written_master_reward_r2,20261124035000_saliksik_complete_manuscript_unlock_r3,20261124051000_saliksik_r4_auto_research_corpus,20261124052000_saliksik_r4_independent_master_grade}.sql; do
 sql -f "$file" >/tmp/setup.log 2>&1 || { tail -25 /tmp/setup.log; exit 1; }
done
sql -c "REVOKE EXECUTE ON FUNCTION public.saliksik_research_request_r4(uuid,text,text,text), public.saliksik_manuscript_access_v1(uuid) FROM authenticated; REVOKE EXECUTE ON FUNCTION public.saliksik_auto_store_r4(uuid,uuid,jsonb), public.saliksik_auto_master_settle_r4(uuid,uuid,jsonb,jsonb,boolean,text,jsonb,jsonb) FROM service_role;"
sql -f scripts/db-reconcile/saliksik_r4_request_quota_serialization_candidate.sql
for attempt in 1 2; do
 sql -f scripts/db-reconcile/saliksik_r4_standby_acl_candidate.sql
done
sql -Atc "select count(*) from public.saliksik_rollout where id and not member_enabled" | grep -Fx 1
sql -f supabase/tests/saliksik_auto_research_security_r4.sql
sql -c "update public.saliksik_rollout set member_enabled=true where id"
if sql -f scripts/db-reconcile/saliksik_r4_standby_acl_candidate.sql >/tmp/rejection.log 2>&1; then
 echo 'Expected active rollout to reject standby ACL change' >&2
 exit 1
fi
grep -F 'SALIKSIK standby ACL requires member rollout to be disabled' /tmp/rejection.log
sql -c "update public.saliksik_rollout set member_enabled=false where id"
sql -c "alter function public.saliksik_manuscript_access_v1(uuid) cost 101"
if sql -f scripts/db-reconcile/saliksik_r4_standby_acl_candidate.sql >/tmp/drift.log 2>&1; then
 echo 'Expected a changed definition to reject the standby ACL change' >&2
 exit 1
fi
grep -F 'SALIKSIK standby ACL requires the reviewed function definitions' /tmp/drift.log
echo SALIKSIK_STANDBY_ACL_FIXTURE_PASS
