import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const sql=readFileSync(new URL('../scripts/db-reconcile/mentoring_accountability_candidate.sql',import.meta.url),'utf8');
test('mentor clock uses actual qualified lesson and assigned learner opportunity, not fixed curriculum',()=>{
 assert.match(sql,/eligible_learner as/);
 assert.match(sql,/ma.mentor_id=p_mentor and ma.is_active/);
 assert.match(sql,/qualified_canonical as/);
 assert.match(sql,/qualified_release as/);
 assert.match(sql,/mentoring_release_recipients/);
 assert.match(sql,/NO_ELIGIBLE_LEARNER_OR_LESSON/);
 assert.match(sql,/gap_seconds between 0 and 7200/);
 assert.match(sql,/first_pending_end\+interval '48 hours'/);
 assert.match(sql,/APPROVED_PAUSE/);
});
test('weekly thresholds, verified recovery and assignment-only guard; disabled by default',()=>{
 assert.match(sql,/values\(true,false\)/);
 assert.match(sql,/seconds>=2592000 then 'suspended'/);
 assert.match(sql,/seconds>=1814400 then 'restricted'/);
 assert.match(sql,/seconds>=1209600 then 'overdue'/);
 assert.match(sql,/seconds>=604800 then 'reminder'/);
 assert.match(sql,/verified_end>prior.last_verified_end/);
 assert.match(sql,/after insert on private.buklod_timed_verified_mentee_v1/);
 assert.match(sql,/old.is_active and old.mentor_id=new.mentor_id and old.disciple_id=new.disciple_id/);
 assert.match(sql,/a.observed_at>=now\(\)-interval '2 hours'/);
 assert.match(sql,/'teaching_open',true/);
 assert.doesNotMatch(sql,/insert into public\.buklod_points_ledger|update public\.buklod_points_ledger|delete from public\.buklod_points_ledger/i);
});
