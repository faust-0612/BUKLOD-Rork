'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {REQUIRED_APPROVAL_EVIDENCE,evaluateRelease,verifyProductionCheckout,APPROVAL_PATH}=require('../scripts/buklod-season2-production-embargo.cjs');
const sourceSha='a'.repeat(40);
const earlyTime=new Date('2026-12-04T08:00:00Z');
const regularTime=new Date('2026-12-05T16:00:01Z');
const evidence=Object.fromEntries(REQUIRED_APPROVAL_EVIDENCE.map(k=>[k,'fixture-evidence:'+k]));
const record={version:1,authorized:true,sourceSha,productionScope:'season2',...evidence};
const earlyRelease={authorized:true,target:'2.0.6-genesis-production-rc',sourceSha,ownerAuthorizationId:record.ownerAuthorizationId};
const run=(approval,ext={})=>evaluateRelease({target:'production',now:earlyTime,sourceSha,season2Files:[{file:'src/app/season2'}],approval,...ext});

test('ordinary evidence alone does not bypass the date lock',()=>{
 assert.equal(run(record).reason,'SEASON2_PRODUCTION_EMBARGO_BEFORE_DEC_6');
 assert.equal(run(null).allowed,false);
});
test('explicit early approval still requires all regular proofs and exact reviewed source',()=>{
 assert.equal(run({...record,earlyRelease}).reason,'SEASON2_EARLY_RECORD_VALID_NORMAL_RELEASE_GATES_STILL_REQUIRED');
 for(const missing of REQUIRED_APPROVAL_EVIDENCE){
  const incomplete={...record,earlyRelease};delete incomplete[missing];
  assert.equal(run(incomplete).allowed,false,missing);
 }
 assert.equal(run({...record,earlyRelease},{sourceSha:'b'.repeat(40)}).allowed,false);
 assert.equal(run({...record,earlyRelease:{...earlyRelease,ownerAuthorizationId:'unmatched-decision-id'}}).allowed,false);
 assert.equal(run({...record,earlyRelease:{...earlyRelease,target:'another-production-runtime'}}).allowed,false);
 assert.equal(run({...record,earlyRelease:{...earlyRelease,authorized:false}}).allowed,false);
 assert.equal(run({...record,earlyRelease:{...earlyRelease,sourceSha:'b'.repeat(40)}}).allowed,false);
});
test('standard on-time reviews, staging, and unrelated fixes retain their current behavior',()=>{
 assert.equal(run(record,{now:regularTime}).allowed,true);
 assert.equal(run(null,{now:regularTime}).allowed,false);
 assert.equal(run(null,{target:'staging'}).allowed,true);
 assert.equal(run(null,{season2Files:[]}).reason,'INDEPENDENT_NON_SEASON2_FIX_REQUIRES_NORMAL_GATES');
});

test('explicit device-only waiver uses three substitute proofs without inventing device results',()=>{
 const {adMobAndroidDeviceEvidenceId,navigationAndroidDeviceEvidenceId,...noDevice}=record;
 const w={authorized:true,scope:'android-manual-device-test-only',targetRuntime:'2.0.6-genesis-production-rc',sourceSha,ownerAuthorizationId:record.ownerAuthorizationId,explicitDecisionId:'fixture-device-decision',exactBuildAutomatedQaId:'fixture-automated-qa',productionBackendReadinessId:'fixture-backend-ready',rollbackReadinessId:'fixture-rollback-ready'};
 const waivable={...noDevice,earlyRelease,manualAndroidDeviceWaiver:w};
 assert.equal(run(waivable).allowed,true);
 assert.equal(run({...waivable,earlyRelease:undefined}).allowed,false);
 for(const key of Object.keys(w)){
  assert.equal(run({...waivable,manualAndroidDeviceWaiver:{...w,[key]:undefined}}).allowed,false,key);
 }
 for(const key of ['stagingRcVerifiedUpdateId','characterAndFinanceReconciliationId','season1SignedFinalResultsId','season2PublishedScheduleId','ownerAuthorizationId']){
  assert.equal(run({...waivable,[key]:undefined}).allowed,false,key);
 }
 assert.equal(run({...waivable,manualAndroidDeviceWaiver:{...w,sourceSha:'b'.repeat(40)}}).allowed,false);
 assert.equal(run({...waivable,manualAndroidDeviceWaiver:{...w,scope:'all-checks'}}).allowed,false);
 assert.equal(run({...waivable,manualAndroidDeviceWaiver:{...w,explicitDecisionId:record.ownerAuthorizationId}}).allowed,false);
 assert.equal(run({...waivable,adMobAndroidDeviceEvidenceId}).allowed,false);
 assert.equal(run({...waivable,navigationAndroidDeviceEvidenceId}).allowed,false);
});

test('detached authorization is exact-SHA bound, bounded and fails on ambiguity',()=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'genesis-approval-'));
 const outerWorkflowSha=process.env.GITHUB_SHA;
 try{
  process.env.GITHUB_SHA=sourceSha;
  fs.mkdirSync(path.join(root,'src/app/season2'),{recursive:true});
  const opts={root,gitRef:'refs/heads/main',now:earlyTime,sourceSha};
  const exact=JSON.stringify({...record,earlyRelease});
  assert.match(verifyProductionCheckout({...opts,detachedApprovalJson:exact}).reason,/EARLY_RECORD_VALID/);
  assert.throws(()=>verifyProductionCheckout({...opts,detachedApprovalJson:''}),/EMBARGO/);
  assert.throws(()=>verifyProductionCheckout({...opts,detachedApprovalJson:JSON.stringify({...record,sourceSha:'b'.repeat(40),earlyRelease})}),/EMBARGO/);
  assert.throws(()=>verifyProductionCheckout({...opts,gitRef:'refs/heads/staging',detachedApprovalJson:exact}),/must be main/);
  process.env.GITHUB_SHA='b'.repeat(40);
  assert.throws(()=>verifyProductionCheckout({...opts,detachedApprovalJson:exact}),/Workflow and local checkout SHA mismatch/);
  process.env.GITHUB_SHA=sourceSha;
  assert.throws(()=>verifyProductionCheckout({...opts,detachedApprovalJson:'bad-private-proof'}),/^Error: Invalid detached Season2 approval JSON; fail closed$/);
  assert.throws(()=>verifyProductionCheckout({...opts,detachedApprovalJson:'x'.repeat(16385)}),/size limit/);
  fs.mkdirSync(path.dirname(path.join(root,APPROVAL_PATH)),{recursive:true});
  fs.writeFileSync(path.join(root,APPROVAL_PATH),exact);
  assert.throws(()=>verifyProductionCheckout({...opts,detachedApprovalJson:exact}),/Ambiguous/);
  assert.match(verifyProductionCheckout({...opts,detachedApprovalJson:''}).reason,/EARLY_RECORD_VALID/);
 }finally{
  if(outerWorkflowSha===undefined)delete process.env.GITHUB_SHA;
  else process.env.GITHUB_SHA=outerWorkflowSha;
  fs.rmSync(root,{recursive:true,force:true});
 }
});
test('Android and web production scope approval only to the gate, not Expo',()=>{
 const fs=require('node:fs');
 for(const file of ['production_android_ota.yml','production_web_deploy.yml']){
  const y=fs.readFileSync(new URL('../.github/workflows/'+file,'file://'+__filename),'utf8');
  assert.equal(y.split('secrets.BUKLOD_SEASON2_RELEASE_APPROVAL_JSON').length,3);
  assert.match(y,/node scripts\/buklod-season2-production-embargo\.cjs --production\s+unset BUKLOD_SEASON2_RELEASE_APPROVAL_JSON/);
 }
});
