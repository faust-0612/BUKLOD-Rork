import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {evaluateMentoringAccountability as evaluate,evaluateMenteeLessonInterval,verifiedMentoringPostEligibility} from '../src/lib/mentoringDualVerificationPolicy.mjs';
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

test('per mentee alternating 1h and 24h intervals, across mentor changes',()=>{
 const h=3600000,d=24*h;
 const a={menteeId:'u',sessionId:'a',countsForInterval:true,startedAtMs:0,endedAtMs:h};
 const b={...a,sessionId:'b',startedAtMs:2*h,endedAtMs:3*h};
 const c={...a,sessionId:'c',startedAtMs:3*h+d,endedAtMs:4*h+d};
 const e=(p,s)=>evaluateMenteeLessonInterval({menteeId:'u',proposedStartMs:p,priorSessions:s,activationAtMs:0});
 assert.equal(e(0,[]).allowed,true);assert.equal(e(2*h-1,[a]).allowed,false);assert.equal(e(2*h,[a]).allowed,true);
 assert.equal(e(3*h+d-1,[a,b]).allowed,false);assert.equal(e(3*h+d,[a,b]).allowed,true);
 assert.equal(e(5*h+d-1,[a,b,c]).allowed,false);assert.equal(e(5*h+d,[a,b,c]).allowed,true);
 assert.equal(e(h,[{...a,menteeId:'other'}]).allowed,true);
 assert.equal(e(h,[{...a,endedAtMs:null}]).reason,'active_session');
 assert.equal(e(3*h,[a,{...b,startedAtMs:h+1}]).allowed,false);
 assert.equal(e(h+d,[a]).allowed,true);
});
test('one official cluster post, consented photo only, no reward loop',()=>{
 const p={sessionId:'s',clusterId:'c',sessionVerified:true,clusterPublishingAuthorized:true,publicPostConsent:true,publicPhotoConsent:true,publicMediaApproved:true,alreadyPublished:false};
 const x=verifiedMentoringPostEligibility(p);assert.equal(x.includePhoto,true);assert.equal(x.authorClusterId,'c');assert.equal(x.personalAuthor,false);assert.equal(x.rewardEligible,false);
 assert.equal(verifiedMentoringPostEligibility({...p,publicPhotoConsent:false}).includePhoto,false);
 assert.equal(verifiedMentoringPostEligibility({...p,publicMediaApproved:false}).includePhoto,false);
 for(const patch of [{publicPostConsent:false},{alreadyPublished:true},{sessionVerified:false},{clusterPublishingAuthorized:false}])assert.equal(verifiedMentoringPostEligibility({...p,...patch}),null);
});
