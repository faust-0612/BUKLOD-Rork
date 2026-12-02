import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {evaluateMentoringAccountability as evaluate} from '../src/lib/mentoringDualVerificationPolicy.mjs';
const day=86400000;
const e=(days,patch={})=>evaluate({nowMs:days*day,eligibleSinceMs:0,lastVerifiedSessionAtMs:null,...patch});
test('rolling verified session restrictions and recovery, no fixed level deadline',()=>{
 for(const [days,status] of [[0,'active'],[7,'reminder'],[14,'overdue'],[21,'restricted'],[30,'suspended']]){const r=e(days);assert.equal(r.status,status);assert.equal(r.teachingOpen,true);}
 assert.equal(e(14).holdActivityShare,true);assert.equal(e(21).restrictAssignments,true);assert.equal(e(30).holdRegularReward,true);
 assert.equal(e(30,{lastVerifiedSessionAtMs:29*day}).status,'active');
 assert.equal(e(21,{role:'mentee'}).restrictNewRewards,true);
 assert.equal(e(30,{hasAvailableLesson:false}).status,'paused');
 assert.equal(e(30,{hasEligibleParticipants:false}).status,'paused');
 assert.equal(e(30,{approvedLeave:true}).status,'paused');
 assert.equal(e(30,{pausedDurationMs:25*day}).status,'active');
 assert.equal(e(30,{pendingUntilMs:31*day}).status,'paused');
 assert.equal(e(30,{pendingUntilMs:40*day}).status,'suspended');
});
test('commitment candidate restricts access to authenticated active cluster member and idempotent receipt',()=>{
 const sql=readFileSync(new URL('../scripts/db-reconcile/mentoring_commitment_candidate.sql',import.meta.url),'utf8');
 assert.match(sql,/scope_type='CLUSTER' and s.status='ACTIVE'/);
 assert.match(sql,/buklod_user_is_active_scope_member\(p_scope_id,actor\)/);
 assert.match(sql,/enable row level security/);
 assert.match(sql,/on conflict do nothing/);
 assert.match(sql,/p_version is distinct from/);
 assert.match(sql,/revoke all on function.*from public,anon,authenticated/);
 const portal=readFileSync(new URL('../src/app/scope/buklod-lesson/index.tsx',import.meta.url),'utf8');
 assert.match(portal,/<BuklodMentoringCommitmentCard scopeId=\{scopeId\}/);
});
