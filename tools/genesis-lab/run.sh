#!/bin/sh
set -eu
db(){ docker exec -i genesis-auth-lab psql -XqAt -U postgres -d finance1 -v ON_ERROR_STOP=1 "$@"; }
as_actor(){
 docker exec -i genesis-auth-lab sh -c 'export PGPASSWORD=$(cat /dev/shm/$1); exec psql -h 127.0.0.1 -XqAt -U "$1" -d finance1 -v ON_ERROR_STOP=1' sh "$1"
}
test "$(docker inspect genesis-auth-lab --format '{{.HostConfig.NetworkMode}}')" = none
if [ "$(db -c "select count(*) from pg_roles where rolname='lab_admin'")" = 0 ]; then
 docker exec -i genesis-auth-lab sh -c 'umask 077; for r in lab_admin lab_member; do head -c32 /dev/urandom|base64 >/dev/shm/$r; done; exec psql -1 -XqAt -U postgres -d finance1 -v ON_ERROR_STOP=1 -v adminpassword="$(cat /dev/shm/lab_admin)" -v memberpassword="$(cat /dev/shm/lab_member)" -f -' <actors.sql
fi
test "$(db -c "select bool_and(auth_method='scram-sha-256') from pg_hba_file_rules where type='host'")" = t
test "$(echo "select current_user='lab_admin' and auth.uid() is not null" |as_actor lab_admin)" = t
if docker exec genesis-auth-lab sh -c 'PGPASSWORD=wrong psql -h 127.0.0.1 -U lab_admin -d finance1 -c "select 1"' 2>/dev/null; then exit 1; fi
share=$(db -c 'select bp_ledger_id from private.lab_share')
award=$(db -c 'select bp_ledger_id from private.lab_case')
call="select public.buklod_admin_apply_mentoring_share_reversal_v1('$share','Isolated authenticated source verification',true)"
if echo "$call" |as_actor lab_member 2>/dev/shm/genesis-denial; then exit 1; fi
grep -q 'System Admin required' /dev/shm/genesis-denial
printf '%s\n' wrong-password member >denials.txt
cid=$(db -c 'select id from private.buklod_mentoring_integrity_cases_v1 limit 1')
if [ -z "$cid" ]; then
 args=$(db -c "select quote_literal(session_id)||','||quote_literal(mentor_id) from private.lab_case")
 cid=$(echo "select public.buklod_admin_open_mentoring_integrity_v1($args,'Isolated financial operator evidence')" |as_actor lab_admin)
 db -c "update private.buklod_mentoring_integrity_cases_v1 set notice_sent_at=now()-interval '25 hours' where id='$cid'"
 echo "select public.buklod_admin_decide_mentoring_integrity_v1('$cid','cheating','Isolated controlled finding')"|as_actor lab_admin >/dev/null
 echo "select public.buklod_appeal_mentoring_integrity_v1('$cid','Isolated appeal statement')"|as_actor lab_member
 echo "select public.buklod_admin_resolve_mentoring_integrity_appeal_v1('$cid',false,'Isolated controlled finding')"|as_actor lab_admin
fi
kind=case
: >actions.txt
for rpc in "select public.buklod_admin_apply_mentoring_case_award_v1('$cid','$award',true)" "$call"; do
 result=$(echo "$rpc"|as_actor lab_admin)
 echo "$kind:$result" >>actions.txt
 test "$result" = REVERSED
 replay=$(echo "$rpc"|as_actor lab_admin)
 test "$replay" = ALREADY_REVERSED
 echo "$kind:$replay" >>actions.txt
 kind=extended
done
db <readback.sql >ledger.json
