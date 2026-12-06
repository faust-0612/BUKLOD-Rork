import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const sql=readFileSync(new URL('../scripts/db-reconcile/mentoring_session_reward_consumer_candidate.sql',import.meta.url),'utf8');
test('financial consumer disabled by default and source-only service permission',()=>{
 assert.match(sql,/values\(true,false\)/);
 assert.match(sql,/not cutover.enabled/);
 assert.match(sql,/s.started_at<cutover.activated_at/);
 assert.match(sql,/revoke all on function public\.buklod_credit_verified_mentoring_reward_v1\(text\) from public,anon,authenticated/);
 assert.match(sql,/grant execute on function public\.buklod_credit_verified_mentoring_reward_v1\(text\) to service_role/);
 assert.match(sql,/buklod_foundation_protected_principals/);
 assert.match(sql,/private\.buklod_is_platform_official_v1/);
});
test('settlement stays open, existing ledgers credited atomically and retries do not duplicate accounts',()=>{
 assert.match(sql,/period.status<>'OPEN'/);
 assert.match(sql,/SETTLEMENT_RECONCILIATION_REQUIRED/);
 assert.match(sql,/event_recording_enabled/);
 assert.match(sql,/expected_bp:=50;expected_qmp:=12/);
 assert.match(sql,/expected_bp:=5;expected_qmp:=1/);
 assert.match(sql,/buklod_award_verification_points_v1/);
 assert.match(sql,/on conflict\(source_event_key\) do nothing returning id into inserted_event/);
 assert.match(sql,/if inserted_event is not null then/);
 assert.match(sql,/qualified_qmp\+excluded.qualified_qmp/);
 assert.match(sql,/QMP ledger receipt mismatch/);
 assert.match(sql,/bp_ledger_id=bp_id,qmp_event_id=qmp_id/);
 assert.doesNotMatch(sql,/create or replace function private\.buklod_community_qmp_record_event_v1/i);
});

test('session lock precedes outbox lock; fresh server accountability required for credit',()=>{
 assert.ok(sql.indexOf('where id=q.session_id for share')<sql.indexOf('and session_id=s.id for update'));
 assert.match(sql,/not a.hold_regular_reward/);
 assert.match(sql,/a.observed_at>=now\(\)-interval '2 hours'/);
 assert.match(sql,/ACCOUNTABILITY_NOT_VERIFIED/);
 assert.match(sql,/where p.id=pid for share/);
 assert.match(sql,/r.scope_id=s.scope_id and r.status='ACTIVE'/);
});
