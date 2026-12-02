import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateMentoringSession,faithfulMentorReward,mentorActivityShare} from '../src/lib/mentoringDualVerificationPolicy.mjs';
const start=1000000,end=start+1200000,now=end+1000;
const session={id:'s',lessonId:'l',lessonVersion:'v',mentorId:'m',rosterIds:['a','b','c'],startedAtMs:start,endedAtMs:end,authorized:true,mentorQualified:true,rosterLocked:true,evidenceValid:true,activityValid:true,overlap:false,flagged:false};
const attendee={userId:'a',sessionId:'s',lessonId:'l',lessonVersion:'v',eligibleAtStart:true,prerequisitePassed:true,previouslyRewarded:false,checkedInAtMs:start,endAttendance:true,assessmentPassed:true,reflectionPassed:true,independentConfirmation:true,assessmentSubmittedAtMs:end,confirmedAtMs:now};
const evaluate=(s=session,p=[attendee],n=now)=>evaluateMentoringSession(s,p,n);
test('hard 20 minute minimum, overlap, idle, flagged and self roster',()=>{
 assert.equal(evaluate({...session,endedAtMs:end-1000}).status,'blocked');
 assert.equal(evaluate().status,'verified');
 for(const patch of [{overlap:true},{activityValid:false},{flagged:true},{rosterIds:['m','a']}])assert.equal(evaluate({...session,...patch}).rewards.length,0);
});
test('exact lesson and identity, no prior or duplicate credit',()=>{
 for(const patch of [{lessonId:'wrong'},{lessonVersion:'wrong'},{previouslyRewarded:true},{userId:'stranger'}])assert.equal(evaluate(session,[{...attendee,...patch}]).rewards.length,0);
 assert.equal(evaluate(session,[attendee,attendee]).rewards.length,0);
});
test('assessment unlock distinct from final verification',()=>{
 const result=evaluate(session,[{...attendee,assessmentPassed:false}]);
 assert.deepEqual(result.unlocked,['a']); assert.equal(result.rewards.length,0);
 assert.equal(evaluate(session,[{...attendee,assessmentSubmittedAtMs:end-1}]).rewards.length,0);
});
test('48 hour deadline inclusive; late confirmation fails',()=>{
 const deadline=end+172800000;
 assert.equal(evaluate(session,[{...attendee,confirmedAtMs:deadline}],deadline).status,'verified');
 assert.equal(evaluate(session,[{...attendee,confirmedAtMs:deadline+1}],deadline+1).status,'expired');
});
test('one base, one per verified learner, no participant reward cap',()=>{
 const r=evaluate(session,[attendee,{...attendee,userId:'b'},{...attendee,userId:'c',assessmentPassed:false}]);
 assert.equal(r.rewards.reduce((a,b)=>a+b.bp,0),60); assert.equal(r.rewards.reduce((a,b)=>a+b.qmp,0),14);
 const roster=Array.from({length:51},(_,i)=>'u'+i);
 const big=evaluate({...session,rosterIds:roster},roster.map(userId=>({...attendee,userId})));
 assert.equal(big.rewards.reduce((a,b)=>a+b.bp,0),305);assert.equal(big.rewards.reduce((a,b)=>a+b.qmp,0),63);
});
test('faithful mentor distinct sessions, one cycle reward',()=>{
 assert.deepEqual(faithfulMentorReward('m','cycle',['1','2','3'],false),{key:'faithful_mentor:m:cycle',bp:200,qmp:5});
 assert.equal(faithfulMentorReward('m','cycle',['1','1','2'],false),null);
 assert.equal(faithfulMentorReward('m','cycle',['1','2','3'],true),null);
});

test('mentor faith activity share preserves learner rewards and has no cap',()=>{
 const source={id:'ledger',menteeId:'u',canonicalCompletionId:'c',activityType:'daily_bible',direction:'credit',serverVerified:true,reversed:false,completedAtMs:1000};
 const a={mentorId:'m',menteeId:'u',activeAtCompletion:true,mentorAuthorized:true,sameCluster:true,protectedPrincipal:false,assignedAtMs:900};
 const run=(s=source,as=[a],keys=[],activated=500)=>mentorActivityShare(s,as,keys,activated);
 for(const [activityType,bp] of [['daily_bible',2],['devotional',2],['abc_growth_lesson',5]]) {
  const e={...source,activityType};
  assert.deepEqual(run(e),{key:'mentor_activity_share:'+activityType+':u:c',mentorId:'m',sourceLedgerId:'ledger',bp,qmp:2});
 }
 for(const patch of [{activityType:'daily_bible_verification'},{activityType:'mentor_activity_share'},{serverVerified:false},{reversed:true},{direction:'debit'}])assert.equal(run({...source,...patch}),null);
 for(const patch of [{assignedAtMs:1001},{mentorId:'u'},{protectedPrincipal:true},{sameCluster:false},{activeAtCompletion:false},{mentorAuthorized:false}])assert.equal(run(source,[{...a,...patch}]),null);
 assert.equal(run(source,[]),null);
 assert.equal(run(source,[a,{...a,mentorId:'other'}]),null);
 assert.equal(run(source,[a],[run().key]),null);
 assert.equal(run({...source,id:'retried'},[a],[run().key]),null);
 assert.equal(run(source,[{...a,mentorId:'new'}],[run().key]),null);
 assert.equal(run(source,[a],[],1001),null);
 const keys=[];
 let bp=0,qmp=0;
 for(let i=0;i<100;i++){const share=run({...source,canonicalCompletionId:'c'+i},[a],keys);keys.push(share.key);bp+=share.bp;qmp+=share.qmp;}
 assert.equal(bp,200); assert.equal(qmp,200);
});
