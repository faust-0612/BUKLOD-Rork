// DEV reference decision kernel only. Not an authorization boundary or deployed backend.
// All inputs must be assembled from trusted, transactionally locked server records.
// Persist unique ledger keys atomically and enforce cross-session uniqueness in DB.
export function evaluateMentoringSession(s, participants, nowMs) {
  const start=s.startedAtMs,end=s.endedAtMs;
  const timeValid=Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&Number.isSafeInteger(nowMs)&&start>=0&&end<=nowMs&&end-start>=1200000;
  const sessionValid=timeValid&&s.authorized===true&&s.mentorQualified===true&&s.rosterLocked===true&&s.evidenceValid===true&&s.activityValid===true&&s.overlap===false&&s.flagged===false&&typeof s.id==="string"&&s.id.length>0&&typeof s.lessonId==="string"&&s.lessonId.length>0&&typeof s.lessonVersion==="string"&&s.lessonVersion.length>0&&typeof s.mentorId==="string"&&s.mentorId.length>0&&Array.isArray(s.rosterIds)&&new Set(s.rosterIds).size===s.rosterIds.length&&!s.rosterIds.includes(s.mentorId);
  const deadline=timeValid?end+172800000:null;
  const valid=[];
  const unlocked=[];
  if(sessionValid&&Array.isArray(participants)){
    const counts=new Map();for(const p of participants)counts.set(p.userId,(counts.get(p.userId)||0)+1);
    for(const p of participants){
      if(!s.rosterIds.includes(p.userId)||p.userId===s.mentorId||counts.get(p.userId)!==1||p.sessionId!==s.id||p.lessonId!==s.lessonId||p.lessonVersion!==s.lessonVersion||p.eligibleAtStart!==true||p.prerequisitePassed!==true||p.previouslyRewarded===true||!Number.isSafeInteger(p.checkedInAtMs)||p.checkedInAtMs<start||p.checkedInAtMs>end||p.endAttendance!==true)continue;
      if(nowMs<=deadline)unlocked.push(p.userId);
      if(p.assessmentPassed!==true||p.reflectionPassed!==true||p.independentConfirmation!==true||!Number.isSafeInteger(p.assessmentSubmittedAtMs)||!Number.isSafeInteger(p.confirmedAtMs)||p.assessmentSubmittedAtMs<end||p.confirmedAtMs<p.assessmentSubmittedAtMs||p.confirmedAtMs>deadline||p.confirmedAtMs>nowMs)continue;
      valid.push(p.userId);
    }
  }
  const rewards=valid.length?[{key:`mentor_session:${s.id}`,bp:50,qmp:12},...valid.map(id=>({key:`mentor_session_mentee:${s.id}:${id}`,bp:5,qmp:1}))]:[];
  return {status:!sessionValid?"blocked":valid.length?"verified":nowMs>deadline?"expired":"pending",deadline,unlocked,verifiedMenteeIds:valid,rewards};
}

export function faithfulMentorReward(mentorId,cycleId,eligibleSessionIds,alreadyAwarded){
 if(alreadyAwarded!==false||!mentorId||!cycleId||!Array.isArray(eligibleSessionIds)||new Set(eligibleSessionIds.filter(x=>typeof x==="string"&&x.length>0)).size<3)return null;
 return {key:`faithful_mentor:${mentorId}:${cycleId}`,bp:200,qmp:5};
}

// Reference policy: server-verified source completion only, no client reward inputs.
// The canonical completion key is globally unique across mentors, even after reassignment.
export function mentorActivityShare(event, assignments, existingShareKeys, activationAtMs) {
  const rates={daily_bible:2,devotional:2,abc_growth_lesson:5};
  if(!event||!Object.hasOwn(rates,event.activityType)||event.direction!=="credit"||event.serverVerified!==true||event.reversed!==false||typeof event.id!=="string"||!event.id||typeof event.menteeId!=="string"||!event.menteeId||typeof event.canonicalCompletionId!=="string"||!event.canonicalCompletionId||!Number.isSafeInteger(event.completedAtMs)||!Number.isSafeInteger(activationAtMs)||event.completedAtMs<activationAtMs||!Array.isArray(assignments)||!Array.isArray(existingShareKeys))return null;
  const matches=assignments.filter(a=>a.menteeId===event.menteeId&&a.activeAtCompletion===true&&a.mentorAuthorized===true&&a.sameCluster===true&&a.protectedPrincipal===false&&typeof a.mentorId==="string"&&a.mentorId&&a.mentorId!==event.menteeId&&Number.isSafeInteger(a.assignedAtMs)&&a.assignedAtMs<=event.completedAtMs);
  if(matches.length!==1)return null;
  const key=`mentor_activity_share:${event.activityType}:${event.menteeId}:${event.canonicalCompletionId}`;
  if(existingShareKeys.includes(key))return null;
  return {key,mentorId:matches[0].mentorId,sourceLedgerId:event.id,bp:rates[event.activityType],qmp:2};
}

// Reference calculation only: all timestamps and pause intervals must be trusted server records.
export function evaluateMentoringAccountability({nowMs,lastVerifiedSessionAtMs,eligibleSinceMs,pausedDurationMs=0,pauseReason=null,pendingUntilMs=null,hasEligibleParticipants=true,hasAvailableLesson=true,approvedLeave=false,role="mentor"}){
 const day=86400000;
 if(!Number.isSafeInteger(nowMs)||!Number.isSafeInteger(eligibleSinceMs)||eligibleSinceMs>nowMs||!Number.isSafeInteger(pausedDurationMs)||pausedDurationMs<0||!["mentor","mentee","exempted_learner"].includes(role))return {status:"unavailable",restrictNewRewards:true};
 if(lastVerifiedSessionAtMs!==null&&(!Number.isSafeInteger(lastVerifiedSessionAtMs)||lastVerifiedSessionAtMs>nowMs))return {status:"unavailable",restrictNewRewards:true};
 const anchor=Math.max(eligibleSinceMs,lastVerifiedSessionAtMs??eligibleSinceMs);
 const days=Math.floor(Math.max(0,nowMs-anchor-pausedDurationMs)/day);
 const paused=!hasEligibleParticipants||!hasAvailableLesson||approvedLeave||pauseReason==="system_outage"||pauseReason==="approved_emergency"||(Number.isSafeInteger(pendingUntilMs)&&pendingUntilMs>=nowMs&&pendingUntilMs<=nowMs+2*day);
 if(paused)return role==="mentor"?{status:"paused",days,holdActivityShare:days>=14,restrictAssignments:days>=21,holdAchievement:days>=21,holdRegularReward:days>=30,teachingOpen:true}:{status:"paused",days,restrictNewRewards:days>=21,teachingOpen:true};
 if(role!=="mentor")return {status:days>=21?"restricted":days>=14?"overdue":days>=7?"reminder":"active",days,restrictNewRewards:days>=21,teachingOpen:true};
 return {status:days>=30?"suspended":days>=21?"restricted":days>=14?"overdue":days>=7?"reminder":"active",days,holdActivityShare:days>=14,restrictAssignments:days>=21,holdAchievement:days>=21,holdRegularReward:days>=30,teachingOpen:true};
}

// Server-only reference: lock per mentee across mentors/scopes and reserve at start; include eligible pending ended sessions.
export function evaluateMenteeLessonInterval({menteeId,proposedStartMs,priorSessions,activationAtMs}){
 const hour=3600000,day=24*hour;
 const fail=()=>({allowed:false,reason:"unavailable",nextEligibleAtMs:null});
 if(typeof menteeId!=="string"||!menteeId||!Number.isSafeInteger(proposedStartMs)||!Number.isSafeInteger(activationAtMs)||proposedStartMs<activationAtMs||!Array.isArray(priorSessions))return fail();
 const relevant=priorSessions.filter(s=>s.menteeId===menteeId&&s.countsForInterval===true);
 if(relevant.some(s=>!s.sessionId||!Number.isSafeInteger(s.startedAtMs)||s.startedAtMs<activationAtMs||s.startedAtMs>proposedStartMs||(s.endedAtMs!==null&&(!Number.isSafeInteger(s.endedAtMs)||s.endedAtMs<s.startedAtMs||s.endedAtMs>proposedStartMs))))return fail();
 if(new Set(relevant.map(s=>s.sessionId)).size!==relevant.length)return fail();
 if(relevant.some(s=>s.endedAtMs===null))return {allowed:false,reason:"active_session",nextEligibleAtMs:null};
 relevant.sort((a,b)=>a.startedAtMs-b.startedAtMs);
 let count=0,lastEnd=null;
 for(const s of relevant){
  if(lastEnd!==null&&s.startedAtMs<lastEnd)return fail();
  if(lastEnd===null||s.startedAtMs-lastEnd>=day)count=1;
  else{if(count>=2||s.startedAtMs-lastEnd<hour)return fail();count=2;}
  lastEnd=s.endedAtMs;
 }
 if(lastEnd===null)return {allowed:true,reason:"first_lesson",nextEligibleAtMs:activationAtMs};
 const next=lastEnd+(count===2?day:hour);
 return {allowed:proposedStartMs>=next,reason:proposedStartMs>=next?"eligible":count===2?"rest_24h":"rest_1h",nextEligibleAtMs:next};
}

// No private evidence becomes public by default. Separate consent and approved public media required.
export function verifiedMentoringPostEligibility({sessionId,clusterId,sessionVerified,clusterPublishingAuthorized,publicPostConsent,publicPhotoConsent,publicMediaApproved,alreadyPublished}){
 if(!sessionId||!clusterId||sessionVerified!==true||clusterPublishingAuthorized!==true||publicPostConsent!==true||alreadyPublished!==false)return null;
 return {sourceKey:`verified_mentoring:${sessionId}`,authorClusterId:clusterId,includePhoto:publicPhotoConsent===true&&publicMediaApproved===true,personalAuthor:false,rewardEligible:false};
}
