'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {REQUIRED_APPROVAL_EVIDENCE,evaluateRelease}=require('../scripts/buklod-season2-production-embargo.cjs');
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
