import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const sql=readFileSync(new URL('../scripts/db-reconcile/mentoring_assessment_gate_candidate.sql',import.meta.url),'utf8');
test('provisional access checks exact lesson scope, membership, existing official gate and evidence, or approved exemption',()=>{
 assert.match(sql,/private\.buklod_exemption_member_v1\(p_user,p_scope\)/);
 assert.match(sql,/public\.buklod_formation_evaluate_stage_access\(p_user,stage\)/);
 assert.match(sql,/PREVIOUS_LESSON_REQUIRED/);
 assert.match(sql,/private\.buklod_has_mentoring_exemption_v1\(p_user,p_scope\)/);
 assert.match(sql,/q.scope_id=p_scope and q.mentor_id<>p_user and q.lesson_kind=p_kind and q.lesson_id=p_lesson/);
 assert.match(sql,/buklod_timed_evidence_validation_v1/);
 assert.match(sql,/q.lesson_version=private\.buklod_timed_lesson_version_v1/);
 assert.match(sql,/now\(\)<=q.ended_at\+interval '48 hours'/);
});
test('response guard is disabled by default, protects canonical and release writes without modifying legacy approval state',()=>{
 assert.match(sql,/values\(true,false\)/);
 assert.match(sql,/if not exists\(select 1 from private\.buklod_mentoring_assessment_cutover_v1 c where c.singleton and c.enabled\) then return new/);
 assert.match(sql,/actor is null or actor<>new.user_id/);
 assert.match(sql,/buklod_get_formation_entry_scope_v1\('LESSON'\)/);
 assert.match(sql,/cardinality\(eligible_scopes\)=1/);
 assert.match(sql,/before insert or update on public.learning_lesson_responses/);
 assert.match(sql,/before insert or update on public.mentoring_release_submissions/);
 assert.match(sql,/Final completion guards must be reconciled/);
});

test('server-owned exact response binding closes separate official completion write routes',()=>{
 assert.match(sql,/create table private\.buklod_mentoring_response_bindings_v1/);
 assert.match(sql,/new.submitted_at:=server_time/);
 assert.match(sql,/primary key\(kind,source_id\)/);
 assert.match(sql,/b.bound_at is distinct from p_submitted/);
 assert.match(sql,/b.response_digest is distinct from private\.buklod_timed_response_digest_v1/);
 assert.match(sql,/b.lesson_version is distinct from private\.buklod_timed_lesson_version_v1/);
 assert.match(sql,/before insert or update on public.lesson_progress/);
 assert.match(sql,/before insert or update on public.member_lesson_attempts/);
 assert.match(sql,/zz_buklod_mentoring_release_completion_guard_v1/);
 assert.match(sql,/Official completion requires an authorized mentoring assessment receipt/);
 assert.match(sql,/b.bound_at<=s.ended_at\+interval '48 hours'/);
 assert.match(sql,/migrate\/reconcile genuine pre-cutover pending approvals/);
});

test('receipt uses canonical grader transaction time with an independent wall-clock deadline guard',()=>{
 assert.match(sql,/server_time:=now\(\)/);
 assert.match(sql,/clock_timestamp\(\)>\(decision->>'deadline'\)::timestamptz/);
 assert.match(sql,/on conflict on constraint buklod_mentoring_response_bindings_v1_pkey/);
});

test('upsert records only the persisted response id after row write, before downstream approval',()=>{
 assert.match(sql,/if tg_when='BEFORE' then\s+new.submitted_at:=server_time;\s+return new;/);
 assert.match(sql,/aaa_buklod_mentoring_response_binding_v1 after insert or update on public.learning_lesson_responses/);
 assert.match(sql,/aaa_buklod_mentoring_release_binding_v1 after insert or update on public.mentoring_release_submissions/);
 assert.match(sql,/zz_buklod_mentoring_release_completion_guard_v1 after insert or update/);
 assert.match(sql,/new.submitted_at is distinct from server_time/);
 assert.match(sql,/Assessment identity cannot change/);
});

test('identity is immutable before scope-category early return',()=>{
 const guard=sql.slice(sql.indexOf('create function private.buklod_mentoring_response_guard_v1'),sql.indexOf('-- Recheck the accepted response'));
 assert.ok(guard.indexOf('Assessment identity cannot change')<guard.indexOf("t.stage_code::text in ('101','102','103','104','105')"));
});
