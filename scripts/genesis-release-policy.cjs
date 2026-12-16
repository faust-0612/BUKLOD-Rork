'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const runtime = '2.0.6-genesis-production-rc';
const branch = 'genesis-32-2452ec5ef238';
const legacy = '01a208f7-4b2b-7b77-b1d4-5a7858edabee';
const embedded = '3db7c7aabea37f9f2efd53ad592f34f1e2e514c015a57ea3da258ee668d1c89a';
const bundle = '2452ec5ef238ce59bca0929f1b0cd3b260f4f3e93f2594666918f9ca611428b2';
const stages = ['reserve','publish','one','ten','full','activate','cutoff','web'];
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const id = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
function requireAll(obj, keys) {
  for (const key of keys) assert.equal(obj?.[key],true,'Missing verified condition: '+key);
}
function age(time,now,ttl) {
  assert(Number.isSafeInteger(time) && time<=now && now-time<=ttl,'stale or future observation');
}
// The registry identifies accounts, not launch attempts. Require an independent
// denominator, crash-before-JS coverage and cohort observations from both sources.
// A signed direct-full request may use a verified first-cohort observation.
// The publisher and journal must independently agree on the actual prior route.
function priorPercent(step,directFull=false) {
  assert(typeof directFull==='boolean');
  assert(!directFull||step==='full','Direct full is limited to the full transition');
  return {reserve:0,publish:0,one:0,ten:1,full:directFull?1:10,activate:100,cutoff:100,web:100}[step];
}
function health(h,step,now,directFull=false) {
  const fraction = priorPercent(step,directFull);
  assert(fraction && h.percent===fraction);
  requireAll(h,['nativeDenominator','earlyCrashesCovered','retainedRelaunch','signedCandidate',
    'matchedBaseline','noIncident','legacyHealthy','financialIntegrity','authHealthy']);
  age(h.end,now,300000);
  for(const name of ['population','assigned','installs','starts','crashes','controlStarts',
    'controlCrashes','start','end','transitionAt']) assert(Number.isSafeInteger(h[name])&&h[name]>=0,name);
  assert(h.start>=h.transitionAt && h.population>=h.assigned && h.assigned>=h.installs &&
    h.installs>0 && h.starts>=h.installs && h.controlStarts>=h.installs &&
    h.controlCrashes<=h.controlStarts && h.crashes<=h.starts,'invalid cohort');
  const expected=Math.ceil(h.population*fraction/100);
  const minimum=Math.min(100,Math.max(1,Math.ceil(expected*0.8)));
  const sparse=h.installs<100;
  assert(h.installs>=minimum && h.installs>=Math.ceil(h.assigned*0.8),'inadequate sample');
  assert(h.end-h.start>=(sparse?24:1)*3600000,'observation window incomplete');
  if(sparse) {
    assert.equal(h.crashes,0);
    assert(h.starts>=2*h.installs);
    requireAll(h,['allObservedRelaunched','smallSampleApproved']);
  }
  assert(h.crashes/h.starts<=0.01 && h.crashes/h.starts-h.controlCrashes/h.controlStarts<=0.005,'crash budget exceeded');
}
// Explicit, owner-approved limited provider monitoring. Never claims pre-JS,
// assignment or same-installation recovery coverage. Native mode is unchanged.
const providerMode='expo-play-vitals-v1';
const DAY=86400000;
function playWindow(x,now,after=0) {
  assert(x && x.package==='org.mzbministry.buklod' && x.versionCode===32);
  assert.equal(x.source,'google-play-android-vitals');
  assert.equal(x.metric,'crashRate');
  assert.equal(x.aggregation,'DAILY');
  assert([x.start,x.end,x.retrievedAt,x.distinctUsers].every(Number.isSafeInteger));
  assert(x.start>=after && x.end-x.start>=23*3600000 && x.end<=x.retrievedAt &&
    x.retrievedAt<=now && now-x.retrievedAt<=300000 && now-x.end<=3*DAY &&
    x.distinctUsers>0,'Missing, stale or incomplete Play Vitals window');
  assert(Number.isFinite(x.crashRate)&&x.crashRate>=0&&x.crashRate<=1);
}
function providerMonitoring(b,now) {
  const m=b.monitoring;
  assert(m && m.mode===providerMode);
  requireAll(m,['ownerAcceptedLimitedCoverage','providerAccessVerified']);
  assert.equal(m.completeNativeCoverage,false);
  assert.equal(m.assignmentCoverage,false);
  playWindow(m.baseline,now);
  assert(m.baseline.crashRate<=0.01,'Unhealthy Play baseline');
}
function providerHealth(b,step,now) {
  const h=b.health;
  assert.equal(h.mode,providerMode);
  assert.equal(h.percent,priorPercent(step,b.directFull===true));
  requireAll(h,['noIncident','legacyHealthy','financialIntegrity','authHealthy','signedCandidate']);
  assert([h.start,h.end,h.transitionAt].every(Number.isSafeInteger));
  age(h.end,now,300000);
  assert(h.start>=h.transitionAt && h.end-h.start>=DAY,'Incomplete provider observation window');
  const x=h.expo;
  assert(x && [x.installs,x.failedInstalls,x.uniqueUsers].every(n=>Number.isSafeInteger(n)&&n>=0));
  assert(x.installs>0&&x.uniqueUsers>0,'No observed Expo users');
  assert(x.failedInstalls/(x.installs+x.failedInstalls)<=0.01,'Expo failure budget exceeded');
  if(x.uniqueUsers<100){assert.equal(x.failedInstalls,0);requireAll(h,['smallSampleApproved']);}
  playWindow(h.playVitals,now,h.transitionAt);
  assert(h.playVitals.start>=h.start && h.playVitals.end<=h.end,'Play interval outside observation window');
  assert(h.playVitals.crashRate<=0.01 && h.playVitals.crashRate-b.monitoring.baseline.crashRate<=0.005,
    'Play build-level crash budget exceeded');
  assert.equal(h.completeNativeCoverage,false);
  assert.equal(h.assignmentCoverage,false);
  // Play metrics are build-wide and may contain embedded and OTA launches.
  // No inference of an exact rollout cohort or recovered local state.
}
function route(base, candidate, percent) {
  assert(id.test(base));
  const data=[{branchId:base,branchMappingLogic:'true'}];
  if(percent!==0){
    assert([1,10,100].includes(percent)&&id.test(candidate)&&candidate!==base);
    data.unshift({branchId:candidate,branchMappingLogic:['and',
      {operand:runtime,clientKey:'runtimeVersion',branchMappingOperator:'=='},
      {operand:percent/100,clientKey:'rolloutToken',branchMappingOperator:'hash_lt'}]});
  }
  return {version:0,data};
}
function signature(raw,pem,sig) {
  const key=crypto.createPublicKey(pem);
  assert.equal(key.asymmetricKeyType,'ed25519');
  assert.equal(typeof raw,'string');
  assert.match(sig,/^[A-Za-z0-9+/]{86}==$/);
  assert(crypto.verify(null,Buffer.from(raw),key,Buffer.from(sig,'base64')),'Invalid release signature');
}
// Owner-approved deferral applies only before the first limited production delivery.
// It is not a claim that client telemetry or actual recovery has been verified.
function deferredActual(b) {
  if (b.deferActualVerification !== true) {
    assert(!Object.hasOwn(b,'deferActualVerification'),'Invalid verification deferral');
    return false;
  }
  assert(['reserve','publish','one'].includes(b.action),'Actual verification cannot be deferred after first delivery');
  assert(!Object.hasOwn(b,'health') && !Object.hasOwn(b,'monitoring'),'Deferred telemetry must not be asserted');
  return true;
}
// Finance deferral permits standby delivery only. Actual lifecycle proof is
// independently signed before expansion/activation. The immutable evidence map
// remains the original QA inventory, not a claim of actual financial writes.
function deferredFinance(b) {
  if(b.deferFinanceVerification!==true){
    assert(!Object.hasOwn(b,'deferFinanceVerification'),'Invalid finance deferral');
    if(Object.hasOwn(b,'actualFinanceProofs')){
      assert.deepEqual(Object.keys(b.actualFinanceProofs).sort(),['MentoringExtendedReversal','MentoringFinance']);
      for(const d of Object.values(b.actualFinanceProofs))assert.match(d,/^sha256:[a-f0-9]{64}$/);
      assert.notEqual(b.actualFinanceProofs.MentoringFinance,b.actualFinanceProofs.MentoringExtendedReversal);
    }
    return false;
  }
  assert(['reserve','publish','one'].includes(b.action),'Finance deferral restricted to standby delivery');
  assert(!Object.hasOwn(b,'actualFinanceProofs'),'Deferred finance cannot assert actual proofs');
  return true;
}
function verify(b,ota,checks,step,now=Date.now()) {
  assert.equal(b.policy,'genesis32-readiness-v2');
  assert.equal(b.action,step);
  if(Object.hasOwn(b,'directFull'))assert(step==='full'&&b.directFull===true,'Invalid direct full request');
  deferredActual(b);
  deferredFinance(b);
  assert(stages.includes(step)||['contain','recover','restore'].includes(step));
  assert.equal(b.releaseSha,ota.releaseSha);
  assert.equal(b.sourceSha,ota.sourceSha);
  assert.equal(b.archiveSha256,ota.archiveSha256);
  assert.equal(b.bundleSha256,bundle);
  assert.equal(ota.bundleSha256,bundle);
  assert.equal(b.runtime,runtime);
  assert.equal(b.build,32);
  assert.equal(b.projectId,'23dad7d0-389a-406e-8dec-08965dab85d8');
  assert.equal(b.legacyManifestId,legacy);
  assert.equal(b.legacyHash,'dSE4-h-NpNWWrleZwkdFD6x9ul18TqM4RHTZPceCPsw');
  assert.match(b.channelId,id);
  assert.match(b.baseId,id);
  assert.equal(b.embeddedSha256,embedded);
  assert.equal(b.stagingGroup,'dcc0f007-2a41-4e26-9f28-75e8958e02db');
  assert.equal(b.branch,branch);
  assert.equal(b.receiptId,ota.backendReceiptId);
  assert.match(b.receiptId,/^[a-zA-Z0-9_.:/-]{12,160}$/);
  assert.match(b.nonce,id);
  assert.match(b.previous,/^[a-f0-9]{64}$/);
  age(b.issuedAt,now,3600000);
  assert(Number.isSafeInteger(b.expiresAt)&&now<b.expiresAt&&b.expiresAt<=b.issuedAt+3600000);
  for(const key of ['rollbackReady','clientBaselineRestored','cutoverPhase']) assert(!Object.hasOwn(b,key));
  const names=[...checks.filter(x=>x!=='Rollback'),'RollbackReadiness'];
  assert.deepEqual(Object.keys(b.evidence).sort(),names.sort());
  for(const name of names) assert.match(b.evidence[name],/^sha256:[a-f0-9]{64}$/);
  requireAll(b,['season1RankingsUnchanged','season1PayoutsUnchanged']);
  if(step==='contain') return;
  if(step==='recover') return requireAll(b,['writesFenced','cutoffDisabled','affectedRouteVerified']);
  if(step==='restore'){
    requireAll(b,['writesFenced','cutoffDisabled','ledgerReconciled','directiveObserved','cachedClientsSafe','cohortsRecovered']);
    const t=b.trace;
    requireAll(t,['signatureVerified','retainedState','stableRelaunch','sameInstallation','noReinstall']);
    assert.match(t.traceDigest,/^[a-f0-9]{64}$/);
    assert.match(t.updateId,id);
    assert.equal(t.updateId,b.updateId);
    assert.equal(t.from,bundle);
    assert.equal(t.to,embedded);
    assert([t.launched,t.directive,t.restored,t.relaunched].every(Number.isSafeInteger));
    assert(0<t.launched&&t.launched<t.directive&&t.directive<t.restored&&t.restored<t.relaunched&&t.relaunched<=now);
    return;
  }
  requireAll(b,['compatible','noIncident','runtimeExclusive','recoveryAuthority','protocolVerified',
    'writeFenceReady','observerReady','protectedExecutor','evidenceVerified','legacyUnchanged']);
  if(Object.hasOwn(b,'monitoring')) providerMonitoring(b,now);
  if(step!=='web') requireAll(b,['cutoffDisabled']);
  if(step==='publish') requireAll(b,['unlinked','branchAbsent']);
  if(stages.indexOf(step)>=2) {
    requireAll(b,['runtimeRouteRehearsed','candidateLocked','allAssetsVerified','riskAccepted']);
    assert.match(b.updateId,id);
    assert.match(b.group,id);
    assert.match(b.candidateId,id);
  }
  if(stages.indexOf(step)>=3) {
    assert.equal(b.health.updateId,b.updateId);
    if(b.monitoring?.mode===providerMode) providerHealth(b,step,now);
    else health(b.health,step,now,b.directFull===true);
  }
  if(['cutoff','web'].includes(step)) requireAll(b,['activatedReadback','reversibleCutoff','fullDelivery','legacyScopedProviderVerified','legacyCoverageVerified','playDeliveryVerified']);
  if(step==='web'){
    requireAll(b,['cutoffVerified']);
    assert.equal(b.webArtifact,16622891120);
    assert.equal(b.webDigest,'6e6b4fc2a27e560566d63d5a0b3155af293702e2d833f42ca6daf9dc04dcdfbb');
  }
}
module.exports={runtime,branch,bundle,legacy,hash,health,verify,signature,route,stages,providerMode,providerMonitoring,providerHealth,deferredActual,deferredFinance,priorPercent};

// Independent Expo observation, separate from the operator's native denominator.
// Unique Expo users and eligible installations are different populations.
function expoWindow(b,report) {
  const h=b.health;
  assert.equal(report.groupId,b.group);
  assert.equal(report.timespan.start,new Date(h.start).toISOString());
  assert.equal(report.timespan.end,new Date(h.end).toISOString());
  assert.equal(report.platforms.length,1);
  const p=report.platforms[0];
  assert.equal(p.updateId,b.updateId);
  assert.equal(p.platform.toLowerCase(),'android');
  const {installs,failedInstalls,uniqueUsers}=p.totals;
  assert([installs,failedInstalls,uniqueUsers].every(n=>Number.isSafeInteger(n)&&n>=0));
  assert(installs>0 && uniqueUsers>0,'Missing independent Expo launches');
  assert.deepEqual({installs,failedInstalls,uniqueUsers},h.expo,'Expo evidence changed');
  const rate=failedInstalls/(installs+failedInstalls);
  if(b.monitoring?.mode===providerMode){
    assert.equal(h.mode,providerMode);
    assert(rate<=0.01,'Expo failure budget exceeded');
    if(uniqueUsers<100) assert.equal(failedInstalls,0,'Failed launch in sparse cohort');
  }else{
    assert(rate<=0.01 && rate-h.controlCrashes/h.controlStarts<=0.005,'Expo failure budget exceeded');
    if(h.installs<100) assert.equal(failedInstalls,0,'Failed launch in sparse cohort');
  }
}
module.exports.expoWindow=expoWindow;

/** Validate the EAS 21.1 channel envelope before checking the exact routing map. */
module.exports.productionChannel=function productionChannel(response){
  const c=response.currentPage??response;
  assert.equal(c.name,'production');
  assert.match(c.id,id);
  assert(Array.isArray(c.updateBranches));
  assert(!c.isPaused);
  return c;
};
