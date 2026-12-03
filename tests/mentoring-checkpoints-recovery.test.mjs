import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {evaluateMentoringAccountability as evaluate} from '../src/lib/mentoringDualVerificationPolicy.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('independent midpoint acknowledgement cannot be supplied by mentor on behalf of learner',()=>{
 const sql=read('scripts/db-reconcile/mentoring_timed_sessions_candidate.sql');
 assert.match(sql,/actor uuid:=auth.uid\(\)/);
 assert.match(sql,/session_id=s.id and user_id=actor and checked_in_at is not null/);
 assert.match(sql,/checked_in_at\+interval '10 minutes'/);
 assert.match(sql,/checkpoint_at\+interval '5 minutes'/);
 assert.match(sql,/s.mentor_checkpoint_at is null/);
 assert.match(sql,/grant execute on function public\.buklod_timed_mentoring_checkpoint_v1\(uuid\) to authenticated/);
 assert.match(read('scripts/db-reconcile/mentoring_assessment_verification_candidate.sql'),/a.checkpoint_at>=a.checked_in_at\+interval '10 minutes'/);
});
test('paused accrued restrictions remain in force until real recovery',()=>{
 const day=86400000;
 const x=evaluate({nowMs:31*day,eligibleSinceMs:0,lastVerifiedSessionAtMs:null,approvedLeave:true});
 assert.equal(x.status,'paused');assert.equal(x.holdActivityShare,true);assert.equal(x.restrictAssignments,true);assert.equal(x.holdAchievement,true);assert.equal(x.holdRegularReward,true);
 const y=evaluate({nowMs:31*day,eligibleSinceMs:0,lastVerifiedSessionAtMs:31*day,approvedLeave:true});
 assert.equal(y.holdActivityShare,false);assert.equal(y.holdRegularReward,false);
 const z=evaluate({nowMs:22*day,eligibleSinceMs:0,lastVerifiedSessionAtMs:null,role:'mentee',approvedLeave:true});assert.equal(z.restrictNewRewards,true);
 const sql=read('scripts/db-reconcile/mentoring_accountability_candidate.sql');assert.doesNotMatch(sql,/has_opportunity and seconds>=/);
});
test('session UI requests actor-bound server status after reopen and independently acknowledges checkpoints',()=>{
 const ui=read('src/components/BuklodTimedMentoringCard.tsx');
 assert.match(ui,/buklod_my_timed_confirmation_v1/);
 assert.match(ui,/Acknowledge my checkpoint/);
 assert.match(ui,/Acknowledge teaching checkpoint/);
 assert.match(ui,/Reward credit is separate/);
 assert.match(ui,/n!==seq.current/);
});

test('learner can explicitly reconfirm revised answers until server deadline; verified participation cannot be replaced',()=>{
 const ui=read('src/components/BuklodTimedMentoringCard.tsx');
 assert.match(ui,/Reconfirm revised assessment/);
 assert.match(ui,/!verifiedStatus\[s.id\]\?\.verified&&<Action/);
 assert.match(ui,/reconfirm them within the server deadline/);
 assert.match(ui,/Confirmation is not approval or a reward/);
});
