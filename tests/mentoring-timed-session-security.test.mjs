import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const sql=readFileSync(new URL('../scripts/db-reconcile/mentoring_timed_sessions_candidate.sql',import.meta.url),'utf8');
test('candidate reserves roster across roles and scopes with sorted transactional locks',()=>{
 assert.match(sql,/select distinct x from unnest\(p_users\) x order by x/);
 assert.match(sql,/pg_advisory_xact_lock/);
 assert.match(sql,/Overlapping active mentoring session/);
 assert.match(sql,/unique\(mentor_id,request_id\)/);
 assert.match(sql,/Request ID reused with different details/);
});
test('candidate records independent check-in and attendance with server minimum and deadline',()=>{
 assert.match(sql,/s.join_code is distinct from p_join_code/);
 assert.match(sql,/session_id=s.id and user_id=actor/);
 assert.match(sql,/checked_in_at\+interval '20 minutes'/);
 assert.match(sql,/s.started_at\+interval '20 minutes'/);
 assert.match(sql,/ts\+interval '48 hours'/);
 assert.match(sql,/ended_pending_evidence/);
});
test('candidate restricts start to authorized cluster member and exact passed lesson; no direct awards',()=>{
 assert.match(sql,/ra.role_key in \('ADMIN','CLUSTER_ADMIN'\)/);
 assert.match(sql,/buklod_mentoring_commitment_v1/);
 assert.match(sql,/a.lesson_id=p_lesson_id and a.review_status='approved'/);
 assert.match(sql,/mentoring_release_recipients/);
 assert.match(sql,/last_end\+interval '24 hours'/);
 assert.match(sql,/last_end\+interval '1 hour'/);
 assert.match(sql,/enable row level security/);
 assert.doesNotMatch(sql,/insert into public\.buklod_points_ledger|buklod_community_qmp_record_event_v1/);
});
