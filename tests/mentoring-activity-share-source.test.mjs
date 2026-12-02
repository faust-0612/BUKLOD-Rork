import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const sql=readFileSync(new URL('../scripts/db-reconcile/mentoring_activity_share_candidate.sql',import.meta.url),'utf8');
test('share captures one immutable canonical completion at verified transition; no retroactive or repeat claim',()=>{
 assert.match(sql,/values\(true,false\)/);
 assert.match(sql,/event_time:=clock_timestamp\(\)/);
 assert.match(sql,/new.reviewed_at<cfg.activated_at/);
 assert.match(sql,/new.completed_at<cfg.activated_at/);
 assert.match(sql,/item:=new.assignment_id::text;src:=new.id;bp_rate:=2/);
 assert.match(sql,/item:=new.devotional_id::text;src:=new.id;bp_rate:=2/);
 assert.match(sql,/item:=new.lesson_id;ledger:=new.point_ledger_id;bp_rate:=5/);
 assert.match(sql,/primary key\(activity,mentee_id,canonical_item\)/);
 assert.match(sql,/qmp integer not null check\(qmp=2\)/);
 assert.match(sql,/on conflict on constraint buklod_mentoring_activity_attribution_v1_pkey do nothing/);
});
test('exact active shared Cluster and authorized mentor, ambiguous attribution withheld',()=>{
 assert.match(sql,/ma.disciple_id=learner and ma.is_active and ma.assigned_at<=event_time and ma.mentor_id<>learner/);
 assert.match(sql,/mm.membership_status='ACTIVE'/);
 assert.match(sql,/lm.scope_id=mm.scope_id and lm.membership_status='ACTIVE'/);
 assert.match(sql,/buklod_foundation_protected_principals/);
 assert.match(sql,/private.buklod_is_platform_official_v1/);
 assert.match(sql,/outcome:='accountability_review'/);
 assert.match(sql,/elsif acc.hold_share then outcome:='inactive_period'/);
 assert.match(sql,/a.observed_at>=event_time-interval '2 hours'/);
 assert.match(sql,/a.attribution_state<>'attributed'/);
 assert.match(sql,/outcome:='ambiguous'/);
});
test('source receipt matches canonical credit, ABAKA uses point ledger id, no new credits',()=>{
 assert.match(sql,/s.assignment_id::text=a.canonical_item and s.status='approved'/);
 assert.match(sql,/s.devotional_id::text=a.canonical_item and s.status='approved'/);
 assert.match(sql,/g.point_ledger_id=a.source_ledger_id/);
 assert.match(sql,/l.activity_type='abc_growth_lesson'/);
 assert.doesNotMatch(sql,/insert into public\.buklod_points_ledger|buklod_community_qmp_record_event_v1\(/i);
});
