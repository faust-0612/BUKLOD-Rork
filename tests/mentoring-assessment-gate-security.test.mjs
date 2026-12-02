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
