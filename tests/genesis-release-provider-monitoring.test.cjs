'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const p=require('../scripts/genesis-release-policy.cjs'),v=require('../scripts/genesis-release-verifier.cjs'),collector=require('../scripts/genesis-release-collector.cjs');
const now=Date.now(),day=86400000,mode=p.providerMode;
const vitals=(start,end)=>({source:'google-play-android-vitals',package:'org.mzbministry.buklod',versionCode:32,metric:'crashRate',aggregation:'DAILY',start,end,retrievedAt:now,distinctUsers:100,crashRate:0.001});
function fixture(action='ten'){
 const baseline=vitals(now-2*day,now-day),playVitals=vitals(now-day,now);
 const b={action,releaseSha:'a'.repeat(40),group:crypto.randomUUID(),updateId:crypto.randomUUID(),
   monitoring:{mode,ownerAcceptedLimitedCoverage:true,providerAccessVerified:true,completeNativeCoverage:false,assignmentCoverage:false,baseline},
   health:{mode,percent:1,start:now-day,end:now,transitionAt:now-day,noIncident:true,legacyHealthy:true,financialIntegrity:true,authHealthy:true,signedCandidate:true,completeNativeCoverage:false,assignmentCoverage:false,smallSampleApproved:true,expo:{installs:2,failedInstalls:0,uniqueUsers:1},playVitals}};
 const feed={source:'authenticated-provider-export',releaseSha:b.releaseSha,transitionDigest:p.hash(JSON.stringify(b)),baseline,baselineReportDigest:'a'.repeat(64),providerAccessVerified:true,playVitals,playReportDigest:'b'.repeat(64),expoReport:{groupId:b.group,timespan:{start:new Date(b.health.start).toISOString(),end:new Date(b.health.end).toISOString()},platforms:[{platform:'android',updateId:b.updateId,totals:b.health.expo}]}};
 return {b,feed};
}
test('provider alternative accepts measured nonzero health without claiming native or assignment coverage',()=>{
 const {b,feed}=fixture();p.providerMonitoring(b,now);p.providerHealth(b,'ten',now);collector.provider(feed,b,now);
 for(const patch of [{completeNativeCoverage:true},{assignmentCoverage:true},{ownerAcceptedLimitedCoverage:false},{providerAccessVerified:false},{baseline:{...b.monitoring.baseline,distinctUsers:0}},{baseline:{...b.monitoring.baseline,versionCode:33}}])
  assert.throws(()=>p.providerMonitoring({...b,monitoring:{...b.monitoring,...patch}},now));
});
test('zero observations, missing Play interval, stale data, anomalies and wrong runtime stage hold',()=>{
 const {b}=fixture();
 for(const patch of [{expo:{installs:0,failedInstalls:0,uniqueUsers:0}},{expo:{installs:2,failedInstalls:1,uniqueUsers:1}},{noIncident:false},{financialIntegrity:false},{authHealthy:false},{smallSampleApproved:false},{percent:10},{completeNativeCoverage:true},{start:now-100},{playVitals:{...b.health.playVitals,distinctUsers:0}},{playVitals:{...b.health.playVitals,crashRate:0.02}},{playVitals:{...b.health.playVitals,retrievedAt:now-400000}},{playVitals:{...b.health.playVitals,start:now-2*day,end:now-day}}])
  assert.throws(()=>p.providerHealth({...b,health:{...b.health,...patch}},'ten',now));
});
test('collector rejects provider substitutions, false coverage and altered time slice',()=>{
 const {b,feed}=fixture();
 for(const patch of [{source:'fixture'},{transitionDigest:'c'.repeat(64)},{providerAccessVerified:false},{baselineReportDigest:''},{playVitals:{...feed.playVitals,versionCode:33}},{expoReport:{...feed.expoReport,groupId:crypto.randomUUID()}},{expoReport:{...feed.expoReport,platforms:[]}}])
  assert.throws(()=>collector.provider({...feed,...patch},b,now));
});
test('signed observer must retain finance evidence, disclose coverage gaps and bind exact health',()=>{
 const {b}=fixture();Object.assign(b,{runtime:p.runtime,build:32,bundleSha256:p.bundle,receiptId:'fixture-only',evidence:Object.fromEntries(Array.from({length:16},(_,i)=>['e'+i,i.toString(16).repeat(64)]))});
 const raw=JSON.stringify(b),keys=crypto.generateKeyPairSync('ed25519'),key=keys.publicKey.export({type:'spki',format:'pem'});
 const o={transitionDigest:p.hash(raw),releaseSha:b.releaseSha,runtime:b.runtime,build:32,bundleSha256:b.bundleSha256,receiptId:b.receiptId,evidence:b.evidence,authenticatedFinance:true,extendedReversal:true,ledgerReconciled:true,historyUnchanged:true,securityVerified:true,monitoring:b.monitoring,providerReportsVerified:true,eligibleInstallations:false,nativeLaunchAttempts:false,earlyCrashCoverage:false,assignmentCoverage:false,health:b.health,group:b.group,updateId:b.updateId};
 const packet=delta=>{const observation=JSON.stringify({...o,...delta});return {raw,observation,signature:crypto.sign(null,Buffer.from('genesis-observation-v1\n'+observation),keys.privateKey).toString('base64')}};
 v.evidence(b,packet({}),key);
 for(const patch of [{earlyCrashCoverage:true},{assignmentCoverage:true},{authenticatedFinance:false},{extendedReversal:false},{providerReportsVerified:false},{health:{}},{monitoring:{}}]) assert.throws(()=>v.evidence(b,packet(patch),key));
});
