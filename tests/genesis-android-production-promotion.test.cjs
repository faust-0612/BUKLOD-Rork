'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const fs=require('node:fs');
const {REQUIRED_APPROVAL_EVIDENCE,evaluateRelease}=require('../scripts/buklod-season2-production-embargo.cjs');
const {decodeManifest,parseToolJson}=require('../scripts/promote-protected-genesis-android.cjs');

test('closure exception affects only the scoped Genesis Android publisher',()=>{
  const sha='a'.repeat(40), scope='genesis-main-android-ota-only';
  const approval={version:1,authorized:true,sourceSha:sha,productionScope:'season2'};
  for(const k of REQUIRED_APPROVAL_EVIDENCE) if(k!=='season1SignedFinalResultsId') approval[k]='synthetic-'+k;
  approval.genesisAppOnlySeason1Waiver={authorized:true,scope,sourceSha:sha,
    targetRuntime:'2.0.6-genesis-production-rc',ownerAuthorizationId:approval.ownerAuthorizationId,
    explicitDecisionId:'synthetic-decision',season1RankingsUnchanged:true,season1PayoutsUnchanged:true,legacyOtaUnchanged:true};
  const inputs={sourceSha:sha,target:'production',now:new Date('2027-01-15'),season2Files:[{file:'fixture'}]};
  assert.equal(evaluateRelease({...inputs,approval}).allowed,false);
  assert.equal(evaluateRelease({...inputs,approval,releaseScope:scope}).allowed,true);
  for(const k of ['season1RankingsUnchanged','season1PayoutsUnchanged','legacyOtaUnchanged']){
    const changed={...approval,genesisAppOnlySeason1Waiver:{...approval.genesisAppOnlySeason1Waiver,[k]:false}};
    assert.equal(evaluateRelease({...inputs,approval:changed,releaseScope:scope}).allowed,false);
  }
  assert.equal(evaluateRelease({...inputs,approval:{...approval,sourceSha:'b'.repeat(40)},releaseScope:scope}).allowed,false);
});

test('Expo multipart parsing supports real protocol framing and rejects duplicate manifests',async()=>{
  const payload={id:'fixture',runtimeVersion:'2.0.6-genesis-production-rc'};
  const part=(name,body)=>'--xyz\r\nContent-Disposition: form-data; name="'+name+'"\r\nContent-Type: application/json\r\n\r\n'+JSON.stringify(body)+'\r\n';
  const envelope=body=>new Response(body+'--xyz--\r\n',{headers:{'content-type':'multipart/mixed; boundary=xyz'}});
  assert.deepEqual(await decodeManifest(envelope(part('extensions',{})+part('manifest',payload))),payload);
  await assert.rejects(decodeManifest(envelope(part('manifest',payload)+part('manifest',payload))),/exactly one manifest/);
  assert.deepEqual(await decodeManifest(new Response(JSON.stringify(payload))),payload);
});

test('publisher rejects push events before any command, and readback rejects main dispatch',()=>{
  const run=(args,env)=>spawnSync(process.execPath,['scripts/promote-protected-genesis-android.cjs',...args],{encoding:'utf8',env});
  const env={GITHUB_EVENT_NAME:'push',GITHUB_REF:'refs/heads/release/genesis-only-production-promote-20261206'};
  const push=run([],env);
  assert.equal(push.status,1);
  assert.match(push.stderr,/workflow_dispatch/);
  const main=run(['--read-existing-receipt'],{GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main'});
  assert.equal(main.status,1);
  assert.match(main.stderr,/push/);
  const workflow=fs.readFileSync('.github/workflows/genesis-android-production-promotion.yml','utf8');
  const readJob=workflow.split('\n  promote:')[0];
  assert.doesNotMatch(readJob,/BUKLOD_SEASON2_RELEASE_APPROVAL_JSON|BUKLOD_GENESIS_BACKEND_CUTOVER_JSON|--destination/);
  assert.match(readJob,/--read-existing-receipt/);
  assert.match(workflow,/promote:\s+if: github.event_name == 'workflow_dispatch' && github.ref == 'refs\/heads\/main'/);
});

test('pinned CLI accepts progress before one JSON payload but rejects ambiguous output',()=>{
 assert.deepEqual(parseToolJson('- Loading\n[{"id":"fixture"}]\n','mock'),[{id:'fixture'}]);
 assert.throws(()=>parseToolJson('[]\n{}','mock'),/invalid JSON/);
 assert.throws(()=>parseToolJson('- error only','mock'),/did not return JSON/);
});
test('Expo permalink read can decode multipart framing when the MIME label is JSON',async()=>{
 const payload={id:'fixture'};
 const body='--eas123\r\nContent-Disposition: form-data; name="manifest"\r\n\r\n'+JSON.stringify(payload)+'\r\n--eas123--\r\n';
 assert.deepEqual(await decodeManifest(new Response(body,{headers:{'content-type':'application/expo+json'}})),payload);
});
