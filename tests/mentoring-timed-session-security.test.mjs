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

test('authenticated role-specific session context and mobile/web controls',()=>{
 assert.match(sql,/case when q.mentor_id=actor and q.state='active' then q.join_code else null end/);
 assert.match(sql,/s.mentor_id=actor or a.user_id=actor/);
 const ui=readFileSync(new URL('../src/components/BuklodTimedMentoringCard.tsx',import.meta.url),'utf8');
 assert.match(ui,/buklod_start_timed_mentoring_v1/);
 assert.match(ui,/buklod_enter_mentoring_session_v1/);
 assert.match(ui,/buklod_my_timed_mentoring_context_v2/);
 assert.match(ui,/Start session and get ID/);
 assert.match(ui,/buklod_timed_mentee_attendance_v1/);
 assert.match(ui,/buklod_end_timed_mentoring_v1/);
 assert.match(ui,/buklod_cancel_timed_mentoring_v1/);
 assert.match(ui,/request.current/);
 assert.match(ui,/n!==seq.current/);
 assert.match(ui,/No reward confirmed/);
});

test('private evidence requires consent, ownership, ended session and existing private object',()=>{
 assert.match(sql,/p_consent is distinct from true/);
 assert.match(sql,/bucket_id='buklod-mentoring-evidence'/);
 assert.match(sql,/s\.evidence_path is null/);
 assert.match(sql,/storage\.objects o where o\.bucket_id='buklod-mentoring-evidence'/);
 assert.match(sql,/state','pending_validation'/);
 const ui=readFileSync(new URL('../src/components/BuklodTimedMentoringCard.tsx',import.meta.url),'utf8');
 assert.match(ui,/buklod_attach_timed_mentoring_evidence_v1/);
 assert.match(ui,/guardian consent for minors/);
 assert.match(ui,/No reward confirmed/);
});
