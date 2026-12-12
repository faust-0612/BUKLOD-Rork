'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,generateKeyPairSync,sign}=require('node:crypto');
const {health,route,runtime,signatures,verify,legacy,branch,bundle}=require('../scripts/genesis-release-policy.cjs');
const {backendChecks}=require('../scripts/promote-protected-genesis-android.cjs');
const now=Date.now();
test('runtime-only rollout preserves exact default and rejects invalid shares',()=>{
  const base=randomUUID(),target=randomUUID();
  for(const p of [1,10,100]){
    const r=route(base,target,p);
    assert.equal(r.data[0].branchMappingLogic[1].operand,runtime);
    assert.equal(r.data[0].branchMappingLogic[2].operand,p/100);
    assert.deepEqual(r.data[1],route(base,null,0).data[0]);
  }
  assert.throws(()=>route(base,base,1));
  assert.throws(()=>route(base,target,99));
});
test('small cohorts need full day, independent native telemetry and repeat launches',()=>{
  const h={percent:1,population:144,assigned:2,installs:2,starts:5,crashes:0,
    controlStarts:100,controlCrashes:0,start:now-86400000,transitionAt:now-86400001,end:now,
    nativeDenominator:true,earlyCrashesCovered:true,retainedRelaunch:true,signedCandidate:true,
    matchedBaseline:true,noIncident:true,legacyHealthy:true,financialIntegrity:true,authHealthy:true,
    allObservedRelaunched:true,smallSampleApproved:true};
  health(h,'ten',now);
  for(const bad of [{population:0},{installs:1},{crashes:1},{nativeDenominator:false},
    {end:now-400000},{start:now-3600000},{smallSampleApproved:false},{starts:3},{percent:10}])
    assert.throws(()=>health({...h,...bad},'ten',now));
  const wide={...h,population:10000,assigned:100,installs:100,starts:100,start:now-3600000};
  health(wide,'ten',now);
  assert.throws(()=>health({...wide,crashes:1},'ten',now));
});
test('review and operation require separate keys and exact message',()=>{
  const keys={},sigs={};
  for(const role of ['operator','reviewer']){
    const k=generateKeyPairSync('ed25519');
    keys[role]=k.publicKey.export({type:'spki',format:'pem'});
    sigs[role]=sign(null,Buffer.from('one'),k.privateKey).toString('base64');
  }
  signatures('one',keys,sigs);
  assert.throws(()=>signatures('ten',keys,sigs));
  assert.throws(()=>signatures('one',{...keys,reviewer:keys.operator},{...sigs,reviewer:sigs.operator}));
});
test('readiness never supplies actual restoration and every feature stays mandatory',()=>{
  const ota={releaseSha:'a'.repeat(40),sourceSha:'b'.repeat(40),archiveSha256:'c'.repeat(64),bundleSha256:bundle,backendReceiptId:'synthetic-approval'};
  const b={...ota,policy:'genesis32-readiness-v2',receiptId:ota.backendReceiptId,action:'one',
    runtime,build:32,projectId:'23dad7d0-389a-406e-8dec-08965dab85d8',legacyManifestId:legacy,
    legacyHash:'dSE4-h-NpNWWrleZwkdFD6x9ul18TqM4RHTZPceCPsw',channelId:randomUUID(),baseId:randomUUID(),
    embeddedSha256:'3db7c7aabea37f9f2efd53ad592f34f1e2e514c015a57ea3da258ee668d1c89a',
    stagingGroup:'7ace75a3-eb71-4745-b823-f76b9ec990b3',branch,nonce:randomUUID(),previous:'0'.repeat(64),
    issuedAt:now,expiresAt:now+60000,evidence:Object.fromEntries(backendChecks.map((k,i)=>
      [k==='Rollback'?'RollbackReadiness':k,'sha256:'+i.toString(16).repeat(64)])),
    season1RankingsUnchanged:true,season1PayoutsUnchanged:true,compatible:true,noIncident:true,runtimeExclusive:true,
    recoveryAuthority:true,protocolVerified:true,writeFenceReady:true,observerReady:true,protectedExecutor:true,
    evidenceVerified:true,legacyUnchanged:true,cutoffDisabled:true,runtimeRouteRehearsed:true,candidateLocked:true,
    allAssetsVerified:true,riskAccepted:true,updateId:randomUUID(),group:randomUUID(),candidateId:randomUUID()};
  verify(b,ota,backendChecks,'one',now);
  for(const name of Object.keys(b.evidence)){
    const e={...b.evidence};delete e[name];
    assert.throws(()=>verify({...b,evidence:e},ota,backendChecks,'one',now));
  }
  for(const delta of [{rollbackReady:true},{clientBaselineRestored:true},{cutoffDisabled:false},{action:'ten'},
    {expiresAt:now},{runtimeExclusive:false},{observerReady:false},{season1PayoutsUnchanged:false}])
    assert.throws(()=>verify({...b,...delta},ota,backendChecks,'one',now));
  const rec={...b,action:'restore',writesFenced:true,ledgerReconciled:true,directiveObserved:true,cachedClientsSafe:true,cohortsRecovered:true};
  assert.throws(()=>verify(rec,ota,backendChecks,'restore',now));
  rec.trace={signatureVerified:true,retainedState:true,stableRelaunch:true,sameInstallation:true,noReinstall:true,
    traceDigest:'a'.repeat(64),updateId:b.updateId,from:bundle,to:b.embeddedSha256,launched:now-4,directive:now-3,restored:now-2,relaunched:now-1};
  verify(rec,ota,backendChecks,'restore',now);
  rec.trace.sameInstallation=false;
  assert.throws(()=>verify(rec,ota,backendChecks,'restore',now));
});

test('live Expo insights must corroborate signed time slice, failures, group and platform',()=>{
  const {expoWindow}=require('../scripts/genesis-release-policy.cjs');
  const expo={installs:4,failedInstalls:0,uniqueUsers:2};
  const b={group:randomUUID(),updateId:randomUUID(),health:{start:1,end:2,installs:2,controlCrashes:0,controlStarts:20,expo}};
  const row={platform:'ANDROID',updateId:b.updateId,totals:expo};
  const data={groupId:b.group,timespan:{start:new Date(1).toISOString(),end:new Date(2).toISOString()},platforms:[row]};
  expoWindow(b,data);
  for(const delta of [{groupId:randomUUID()},{timespan:{start:'old'}},{platforms:[]},
    {platforms:[row,row]},{platforms:[{...row,platform:'ios'}]},
    {platforms:[{...row,totals:{...expo,installs:3}}]}])
    assert.throws(()=>expoWindow(b,{...data,...delta}));
  expo.installs=0;
  assert.throws(()=>expoWindow(b,data));
  expo.installs=1000;
  expo.failedInstalls=1;
  assert.throws(()=>expoWindow(b,data));
});
