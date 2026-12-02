import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateMentoringSession,faithfulMentorReward} from '../src/lib/mentoringDualVerificationPolicy.mjs';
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
