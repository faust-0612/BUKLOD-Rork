'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const policy=require('./genesis-release-policy.cjs');
const artifact=require('./read-genesis-protected-android-artifact.cjs');
const repo='faust-0612/BUKLOD-Rork';
const workflow=repo+'/.github/workflows/genesis-android-production-promotion.yml@refs/heads/main';
const fingerprint=key=>policy.hash(crypto.createPublicKey(key).export({type:'spki',format:'der'}));

const approvalDigest=(raw,ota)=>policy.hash(JSON.stringify([raw,ota]));
function binding(env,raw,ota,githubEvidence=false) {
  assert.equal(env.GITHUB_REPOSITORY,repo);
  assert.equal(env.GITHUB_WORKFLOW_REF,workflow);
  assert.equal(env.GITHUB_EVENT_NAME,'workflow_dispatch');
  assert.equal(env.GITHUB_REF,'refs/heads/main');
  assert.equal(env.GITHUB_REF_PROTECTED,'true');
  assert.equal(env.GITHUB_ACTOR,'faust-0612');
  assert.equal(env.GITHUB_TRIGGERING_ACTOR,'faust-0612');
  assert.match(env.GITHUB_RUN_ID,/^[1-9]\d*$/);
  assert.match(env.GITHUB_RUN_ATTEMPT,/^[1-9]\d*$/);
  if(githubEvidence&&ota.releaseSha!==env.GITHUB_SHA){
    const qa=require('./genesis-release-github.cjs');
    const b=JSON.parse(raw);
    assert(['one','contain','recover'].includes(env.GENESIS_STEP));
    assert.equal(b.action,env.GENESIS_STEP);
    assert.equal(ota.releaseSha,b.releaseSha);
    qa.publishedIdentity(b);
  }else if(!githubEvidence && ota.releaseSha!==env.GITHUB_SHA){
    // Bind the current executor in the exact request digest and retain the
    // immutable release identity recorded at publication.
    const b=JSON.parse(raw);
    assert.match(env.GITHUB_SHA,/^[a-f0-9]{40}$/);
    assert.equal(b.executorSha,env.GITHUB_SHA);
    assert.equal(b.action,env.GENESIS_STEP);
    assert(['ten','full','activate','cutoff','web','contain','recover','restore'].includes(b.action));
    const {published}=require('./genesis-release-github.cjs');
    for(const [key,value] of Object.entries(published))assert.equal(b[key],value);
    assert.equal(ota.releaseSha,published.releaseSha);
    assert.equal(ota.backendReceiptId,published.receiptId);
    if(['contain','recover'].includes(b.action))assert([1,10,100].includes(b.percent));
  }else assert.equal(env.GITHUB_SHA,ota.releaseSha);
  assert(artifact.identity(ota)&&ota.preservedArchive);
  const digest=approvalDigest(raw,ota);
  assert.equal(env.GENESIS_APPROVAL_DIGEST,digest,'Owner dispatch must authorize exact release bytes');
  // GitHub authenticates the owner. The read-only observer still authenticates
  // evidence independently. Emergency containment never needs a live observer.
  const emergency=['contain','recover'].includes(env.GENESIS_STEP);
  const machine=githubEvidence?'github-actions-standby-v1':emergency?'emergency-no-observer':fingerprint(env.GENESIS_OBSERVER_KEY);
  return policy.hash(JSON.stringify(['genesis-github-owner-v1',workflow,env.GITHUB_SHA,
    env.GITHUB_RUN_ID,env.GITHUB_RUN_ATTEMPT,env.GENESIS_STEP,digest,machine]));
}

function evidence(b,packet,key) {
  // No online observer dependency for stopping writes or issuing the recovery directive.
  if(['contain','recover'].includes(b.action))return;
  policy.signature('genesis-observation-v1\n'+packet.observation,key,packet.signature);
  validateObservation(b,packet.raw,JSON.parse(packet.observation));
}
// Semantic validation is shared with the independently authenticated
// GitHub verifier. Calling it is NOT a substitute for provenance verification.
function validateObservation(b,raw,o){
  assert.equal(o.transitionDigest,policy.hash(raw));
  for(const field of ['releaseSha','runtime','build','bundleSha256','receiptId','evidence'])
    assert.deepEqual(o[field],b[field]);
  assert.equal(new Set(Object.values(o.evidence)).size,16);
  if(b.action==='restore'){
    assert.deepEqual(o.trace,b.trace);
    assert.equal(o.cohortsRecovered,true);
    assert.equal(o.ledgerReconciled,true);
    return;
  }
  for(const field of ['historyUnchanged','securityVerified'])
    assert.equal(o[field],true,'Missing automated observation '+field);
  if(policy.deferredFinance(b)){
    assert.equal(o.financeVerificationDeferred,true);
    assert.equal(o.financeStandbyVerified,true);
    for(const field of ['authenticatedFinance','extendedReversal','ledgerReconciled'])
      assert.equal(o[field],false,'Deferred finance cannot claim actual lifecycle proof');
  }else{
    for(const field of ['authenticatedFinance','extendedReversal','ledgerReconciled'])
      assert.equal(o[field],true,'Missing automated observation '+field);
    if(b.actualFinanceProofs)assert.deepEqual(o.actualFinanceProofs,b.actualFinanceProofs);
  }
  if(policy.deferredActual(b)){
    assert.equal(o.actualVerificationDeferred,true);
    for(const field of ['eligibleInstallations','nativeLaunchAttempts','earlyCrashCoverage','assignmentCoverage','providerReportsVerified'])
      assert.equal(o[field],false,'Deferred verification cannot claim telemetry');
  }else if(b.monitoring?.mode===policy.providerMode){
    assert.deepEqual(o.monitoring,b.monitoring);
    assert.equal(o.providerReportsVerified,true);
    for(const field of ['nativeLaunchAttempts','earlyCrashCoverage','assignmentCoverage','eligibleInstallations'])
      assert.equal(o[field],false,'Unsupported native coverage assertion');
  }else{
    for(const field of ['eligibleInstallations','nativeLaunchAttempts','earlyCrashCoverage','assignmentCoverage'])
      assert.equal(o[field],true,'Missing automated observation '+field);
  }
  if(['ten','full','activate','cutoff','web'].includes(b.action)){
    assert.equal(o.group,b.group);
    assert.equal(o.updateId,b.updateId);
    assert.deepEqual(o.health,b.health);
  }
}
function verifyPacket(env,packet) {
  const {raw,ota}=packet;
  const digest=binding(env,raw,ota);
  const b=JSON.parse(raw);
  const {backendChecks}=require('./promote-protected-genesis-android.cjs');
  policy.verify(b,ota,backendChecks,env.GENESIS_STEP);
  evidence(b,packet,env.GENESIS_OBSERVER_KEY);
  return digest;
}
function enforce(env,raw,ota){
  assert.equal(env.GITHUB_JOB,'promote');
  if(env.GENESIS_GITHUB_REQUEST){
    const qa=require('./genesis-release-github.cjs');
    const packet=qa.request(env);
    assert.equal(packet.raw,raw);
    assert.deepEqual(packet.ota,ota);
    const verdict=binding(env,raw,ota,true);
    assert.equal(env.GENESIS_VERDICT,verdict);
    const db=JSON.parse(Buffer.from(env.GENESIS_SNAPSHOT,'base64').toString());
    assert.equal(env.GENESIS_AUDIT,qa.proof(env,db,verdict));
    qa.observe(env,packet,db);
    return;
  }
  const packet=JSON.parse(env.GENESIS_VERIFICATION_PACKET);
  assert.equal(packet.raw,raw,'Approval changed after verification');
  assert.deepEqual(packet.ota,ota);
  assert.equal(env.GENESIS_VERDICT,verifyPacket(env,packet),'Missing or mismatched verification job');
}
function protection(environment,rules) {
  assert.equal(environment.id,29445705048);
  assert.equal(environment.can_admins_bypass,false);
  assert.equal(environment.deployment_branch_policy?.custom_branch_policies,true);
  assert.equal(environment.deployment_branch_policy?.protected_branches,false);
  assert.equal(rules.total_count,1);
  assert.deepEqual(rules.branch_policies.map(({type,name})=>[type,name]),[['branch','main']]);
}
async function github(env,path) {
  const url='https://api.github.com/repos/'+repo+path;
  const get=headers=>fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000),headers});
  let response=await get({Authorization:'Bearer '+env.GITHUB_TOKEN});
  // The public repository exposes these exact settings without authentication.
  if(response.status===403 && path.startsWith('/environments/'))response=await get({});
  if(!response.ok)throw Error('GitHub configuration read failed');
  return response.json();
}
function runIdentity(env,r){
  assert.equal(String(r.id),env.GITHUB_RUN_ID);
  assert.equal(String(r.run_attempt),env.GITHUB_RUN_ATTEMPT);
  assert.equal(r.event,'workflow_dispatch');
  assert.equal(r.head_branch,'main');
  assert.equal(r.head_sha,env.GITHUB_SHA);
  assert.equal(r.path,'.github/workflows/genesis-android-production-promotion.yml');
  assert.equal(r.repository?.full_name,repo);
  assert.equal(r.actor?.login,'faust-0612');
  assert.equal(r.triggering_actor?.login,'faust-0612');
}
async function run(env){
  assert.equal(env.GITHUB_JOB,'verify-owner');

  const [main,environment,rules,execution]=await Promise.all(['/branches/main','/environments/production',
    '/environments/production/deployment-branch-policies','/actions/runs/'+env.GITHUB_RUN_ID].map(path=>github(env,path)));
  runIdentity(env,execution);
  assert(main.protected && main.commit.sha===env.GITHUB_SHA);
  protection(environment,rules);
  console.log('GitHub owner, run, protected main and production rules verified');
  let digest;
  if(env.GENESIS_GITHUB_REQUEST||env.GENESIS_STEP==='github-preflight'){
    const qa=require('./genesis-release-github.cjs');
    const files=await qa.authenticate(path=>github(env,path),env.GITHUB_SHA);
    console.log('GitHub verified the pinned jobs, archive, staging, recovery and '+Object.keys(files).length+' QA receipts');
    if(env.GENESIS_STEP==='github-preflight'){
      assert.equal(env.GENESIS_APPROVAL_DIGEST,'READ_ONLY');
      digest=policy.hash(JSON.stringify(['read-only',env.GITHUB_RUN_ID,env.GITHUB_RUN_ATTEMPT,env.GITHUB_SHA,files]));
    }else{
      const packet=qa.request(env);
      digest=binding(env,packet.raw,packet.ota,true);
    }
  }else{
    const packet=JSON.parse(env.GENESIS_VERIFICATION_PACKET);
    digest=verifyPacket(env,packet);
    if(!['contain','recover','restore'].includes(env.GENESIS_STEP))
      artifact.verifySourceTree(packet.ota.sourceSha,env.GITHUB_SHA);
  }
  fs.appendFileSync(env.GITHUB_OUTPUT,'verdict='+digest+'\n');
}
module.exports={protection,binding,verifyPacket,enforce,evidence,validateObservation,approvalDigest,runIdentity};
if(require.main===module)run(process.env).catch(()=>{
  console.error('Genesis automated verification failed. No execution grant.');
  process.exitCode=1;
});
