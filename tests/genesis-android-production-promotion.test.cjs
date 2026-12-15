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


test('protected Actions artifact evidence binds exact repo, compiler, branch, hash and workflow',()=>{
 const {identity,verifyGitHubIdentity,assertDiff,isArchiveHost}=require('../scripts/read-genesis-protected-android-artifact.cjs');
 const ota={sourceSha:'a'.repeat(40),releaseSha:'b'.repeat(40),workflowRunId:100,artifactId:200,archiveSha256:'1'.repeat(64),bundleSha256:'2'.repeat(64)};
 const repo={full_name:'faust-0612/BUKLOD-Rork'};
 const run={id:100,repository:repo,head_repository:repo,head_sha:ota.sourceSha,head_branch:'qa/genesis-206-coordinated-final-20261206',
   path:'.github/workflows/genesis-206-coordinated-final-export-qa.yml',conclusion:'success'};
 const artifact={id:200,workflow_run:{id:100,head_sha:ota.sourceSha},name:'genesis-206-exact-android-rc-'+ota.sourceSha,
   digest:'sha256:'+ota.archiveSha256,expired:false};
 assert.ok(identity(ota));
 verifyGitHubIdentity(ota,run,artifact);
 assert.throws(()=>verifyGitHubIdentity(ota,{...run,conclusion:'skipped'},artifact));
 assert.throws(()=>verifyGitHubIdentity(ota,{...run,head_sha:ota.releaseSha},artifact));
 assert.throws(()=>verifyGitHubIdentity(ota,run,{...artifact,digest:'sha256:'+ota.bundleSha256}));
 assert.doesNotThrow(()=>assertDiff(['.github/workflows/genesis-android-production-promotion.yml']));
 assert.throws(()=>assertDiff(['src/app/_layout.tsx']),/differs/);
 assert.throws(()=>assertDiff(['package-lock.json']),/differs/);
 assert.ok(isArchiveHost('https://fixture.blob.core.windows.net/artifact'));
 assert.ok(!isArchiveHost('https://fixture.blob.core.windows.net.example.test/artifact'));
 assert.ok(!isArchiveHost('https://test@fixture.blob.core.windows.net/artifact'));
});

test('controlled publication only targets locked candidate and never republishes or globally remaps',()=>{
 const source=fs.readFileSync('scripts/promote-protected-genesis-android.cjs','utf8').split('async function run() {')[1];
 assert.match(source,/downloadArtifact\(ota,scratch,env.GITHUB_TOKEN\)/);
 assert.match(source,/cli\('update','--branch',target,'--platform','android','--environment','production',\s*'--skip-bundler'/);
 assert.doesNotMatch(source,/update:republish|channel:edit|'--branch',channel/);
 assert.match(source,/const target=policy.branch/);
 assert.match(source,/cli\('channel:rollout',channel/);
 assert.match(source,/verifyBytes\(live,ota.bundleSha256\)/);
 assert.match(source,/mandatoryUpdateChanged:false/);
 const workflow=fs.readFileSync('.github/workflows/genesis-android-production-promotion.yml','utf8');
 const rehearsal=workflow.split('\n  direct-artifact-qa:')[1].split('\n  promote:')[0];
 assert.doesNotMatch(rehearsal,/EXPO_TOKEN|BUKLOD_GENESIS_BACKEND_CUTOVER_JSON|environment: production/);
});

test('protected backend approval binds exact prepared receipt and all mandatory automated evidence',()=>{
 const {validateBackendReceipt,backendChecks}=require('../scripts/promote-protected-genesis-android.cjs');
 assert.deepEqual(backendChecks, [
  'Wall','SALIKSIK','Academy','AcademyQRStandby','Mentoring','ABAKA','Journal','Utos',
  'Reporting','Notifications','MentoringFinance','MentoringExtendedReversal','AdMob',
  'InstantNavigation','CommunityCoordinator','Rollback'
 ]);
 const now=Date.parse('2026-12-07T00:00:00Z');
 const ota={sourceSha:'a'.repeat(40),archiveSha256:'b'.repeat(64),bundleSha256:'c'.repeat(64),backendReceiptId:'synthetic-prepare-receipt'};
 const releaseSha='d'.repeat(40);
 const receipt={...ota,releaseSha,receiptId:ota.backendReceiptId,runtime:'2.0.6-genesis-production-rc',state:'release-ready',cutoverPhase:'prepared',rollbackReady:true,cutoffDisabled:true,legacyManifestId:'11111111-1111-1111-1111-111111111111',verifiedAt:new Date(now).toISOString(),evidence:Object.fromEntries(backendChecks.map(x=>[x,'fixture-only:'+x]))};
 assert.doesNotThrow(()=>validateBackendReceipt(ota,receipt,releaseSha,now));
 for(const invalid of [undefined,null,'','  ','line\nbreak','valid-prefix\n',7,'a'.repeat(161)]){
  assert.throws(()=>validateBackendReceipt({...ota,backendReceiptId:invalid},receipt,releaseSha,now),/receipt identifiers required/);
  assert.throws(()=>validateBackendReceipt(ota,{...receipt,receiptId:invalid},releaseSha,now),/receipt identifiers required/);
 }
 assert.throws(()=>validateBackendReceipt(ota,{...receipt,receiptId:'different-receipt'},releaseSha,now),/Matching prepared/);
 assert.throws(()=>validateBackendReceipt(ota,{...receipt,evidence:{...receipt.evidence,GovernmentUpdates:'fixture-only:retired'}},releaseSha,now),/Incomplete/);
 const obsoleteQrEvidence={...receipt.evidence,AcademyQR:'fixture-only:obsolete-live-qr'};delete obsoleteQrEvidence.AcademyQRStandby;
 assert.throws(()=>validateBackendReceipt(ota,{...receipt,evidence:obsoleteQrEvidence},releaseSha,now),/Incomplete/);
 for(const name of backendChecks){const incomplete={...receipt,evidence:{...receipt.evidence}};delete incomplete.evidence[name];assert.throws(()=>validateBackendReceipt(ota,incomplete,releaseSha,now),/Incomplete/);}
 for(const patch of [{bundleSha256:'e'.repeat(64)},{cutoverPhase:'standby'},{legacyManifestId:'not-a-manifest'},{rollbackReady:false},{cutoffDisabled:false},{releaseSha:'e'.repeat(40)}])assert.throws(()=>validateBackendReceipt(ota,{...receipt,...patch},releaseSha,now),/Matching prepared/);
 assert.throws(()=>validateBackendReceipt(ota,receipt,releaseSha,now+3600001),/expired/);
 const source=fs.readFileSync('scripts/promote-protected-genesis-android.cjs','utf8');assert.match(source,/prior.id===backend.legacyManifestId/);
});

test('protected production entry rejects missing or mismatched approvals before artifact intake',t=>{
 const {execFileSync}=require('node:child_process');
 const path=require('node:path');
 const os=require('node:os');
 const scripts=['promote-protected-genesis-android.cjs','read-genesis-protected-android-artifact.cjs',
   'buklod-season2-production-embargo.cjs'].map(name=>'scripts/'+name);
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'genesis-promotion-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.mkdirSync(path.join(root,'scripts'));
 for(const script of scripts) fs.copyFileSync(script,path.join(root,script));
 const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();
 fs.mkdirSync(path.join(root,'src/features/season2/genesis'),{recursive:true});
 fs.writeFileSync(path.join(root,'src/features/season2/genesis/fixture.ts'),'export {};');
 git('init','-q');
 git('add','.');
 git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','Synthetic source');
 const sha=git('rev-parse','HEAD');
 const ota={platform:'android',packageName:'org.mzbministry.buklod',projectId:'23dad7d0-389a-406e-8dec-08965dab85d8',
   runtime:'2.0.6-genesis-production-rc',channel:'production',sourceSha:sha,releaseSha:sha,
   workflowRunId:1,artifactId:2,archiveSha256:'a'.repeat(64),bundleSha256:'b'.repeat(64)};
 const approval={version:1,authorized:true,productionScope:'season2',sourceSha:sha,androidOta:ota,
   ...Object.fromEntries(REQUIRED_APPROVAL_EVIDENCE.map(key=>[key,'fixture-'+key]))};
 approval.earlyRelease={authorized:true,target:ota.runtime,sourceSha:sha,ownerAuthorizationId:approval.ownerAuthorizationId};
 const promote=fs.readFileSync('.github/workflows/genesis-android-production-promotion.yml','utf8').split('\n  promote:\n')[1];
 assert.match(promote,/^    environment: production$/m);
 for(const key of ['BUKLOD_SEASON2_RELEASE_APPROVAL_JSON','GENESIS_VERIFICATION_PACKET'])
   assert.ok(promote.includes(key+': ${{ secrets.'+key+' }}'));
 function reject(record,reason,backend) {
   const env={PATH:process.env.PATH,GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main',
     GITHUB_SHA:sha,EXPO_TOKEN:'synthetic-no-access'};
   if(record) env.BUKLOD_SEASON2_RELEASE_APPROVAL_JSON=JSON.stringify(record);
   if(backend) env.GENESIS_VERIFICATION_PACKET=JSON.stringify({raw:JSON.stringify(backend),ota:record.androidOta});
   const check=spawnSync(process.execPath,[scripts[0]],{cwd:root,env,encoding:'utf8',timeout:10000});
   assert.equal(check.status,1,check.stderr);
   assert.match(check.stderr,reason);
 }
 reject(null,/SEASON2 PRODUCTION BLOCK/);
 reject({...approval,productionScope:'staging'},/SEASON2 PRODUCTION BLOCK/);
 reject({...approval,sourceSha:'f'.repeat(40)},/SEASON2 PRODUCTION BLOCK/);
 reject(approval,/Protected verification packet missing/);
 assert.doesNotMatch(promote,/BUKLOD_GENESIS_BACKEND_CUTOVER_JSON:/);
 for(const mismatch of [{runtime:'1.3.2'},{channel:'staging'},{artifactId:0},{releaseSha:'e'.repeat(40)}]){
   reject({...approval,androidOta:{...ota,...mismatch}},/Approved OTA identity does not match/, {});
 }
});


test('preserved artifact requires exact original and wrapper identities, and rejects drift',()=>{
 const {identity,verifyPreservedIdentity}=require('../scripts/read-genesis-protected-android-artifact.cjs');
 const ota={...{"sourceSha":"5a98dd67c5a90c44999e8c7dd46f72084bf7a0ed","workflowRunId":49120370171,"artifactId":16679135715,"archiveSha256":"60354234fc408b0f5f9f538215dade6e4948a3fa63175241c6574cbf3c019071","bundleSha256":"42f5d8c770a6276aa6db04cfb5f1a26f5ef4e6e94f20dc452971f8be0d0609f9"},releaseSha:'b'.repeat(40),preservedArchive:{"workflowRunId":49120881333,"artifactId":16679041613,"archiveSha256":"21e61e7fcc3a9fd49e1d538937d67827aa1f2058643d86f4f654b858c53b7919","sourceSha":"3550dd3654aac7fb2c1db86604d803326a5bad45"}};
 const p=ota.preservedArchive, repo={full_name:'faust-0612/BUKLOD-Rork'};
 const original={id:ota.workflowRunId,repository:repo,head_repository:repo,head_sha:ota.sourceSha,head_branch:'qa/genesis-206-coordinated-final-20261206',path:'.github/workflows/genesis-206-coordinated-final-export-qa.yml',conclusion:'success'};
 const run={id:p.workflowRunId,repository:repo,head_repository:repo,head_sha:p.sourceSha,head_branch:'dev/genesis-artifact-preservation-20261212',event:'push',path:'.github/workflows/genesis-exact-artifact-preservation.yml',conclusion:'success'};
 const artifact={id:p.artifactId,workflow_run:{id:p.workflowRunId,head_sha:p.sourceSha},name:'genesis-original-16679135715-preservation',digest:'sha256:'+p.archiveSha256,expired:false};
 assert.ok(identity(ota));
 assert.equal(identity({...ota,preservedArchive:{...p,artifactId:16614028400}}),false);
 assert.equal(identity({...ota,artifactId:16417681491}),false);
 verifyPreservedIdentity(ota,original,run,artifact);
 for(const k of Object.keys(p)) assert.equal(identity({...ota,preservedArchive:{...p,[k]:null}}),false);
 assert.equal(identity({...ota,bundleSha256:'e'.repeat(64)}),false);
 assert.equal(identity({...ota,preservedArchive:null}),false);
 assert.throws(()=>verifyPreservedIdentity(ota,{...original,conclusion:'failure'},run,artifact));
 assert.throws(()=>verifyPreservedIdentity(ota,original,{...run,head_sha:'e'.repeat(40)},artifact));
 assert.throws(()=>verifyPreservedIdentity(ota,original,run,{...artifact,expired:true}));
 assert.throws(()=>verifyPreservedIdentity(ota,original,run,{...artifact,digest:'sha256:'+ota.archiveSha256}));
});
test('wrapper extraction refuses extra entries, wrong member and modified original bytes',t=>{
 const path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
 const {execFileSync}=require('node:child_process');
 const {unwrapPreserved}=require('../scripts/read-genesis-protected-android-artifact.cjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genesis-preservation-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const digest=crypto.createHash('sha256').update('fixture').digest('hex');
 const build=(name,entries)=>{
   const file=path.join(dir,name+'.zip');
   execFileSync('python3',['-c','import sys,zipfile,json; z=zipfile.ZipFile(sys.argv[1],"w"); [z.writestr(k,v) for k,v in json.loads(sys.argv[2]).items()]; z.close()',file,JSON.stringify(entries)]);
   return file;
 };
 const valid=build('valid',{'original-16679135715.zip':'fixture'});
 unwrapPreserved(valid,path.join(dir,'out'),digest);
 assert.equal(fs.readFileSync(path.join(dir,'out'),'utf8'),'fixture');
 assert.throws(()=>unwrapPreserved(valid,path.join(dir,'wronghash'),'a'.repeat(64)));
 assert.throws(()=>unwrapPreserved(build('extra',{'original-16679135715.zip':'fixture','extra':'x'}),path.join(dir,'extra'),digest));
 assert.throws(()=>unwrapPreserved(build('wrong',{'../original-16679135715.zip':'fixture'}),path.join(dir,'wrong'),digest));
});

test('protected CDN verification carries protocol asset headers only to initial trusted URL',async()=>{
 const {verifyBytes}=require('../scripts/promote-protected-genesis-android.cjs');
 const bytes=Buffer.from('synthetic android bundle'),sha=require('node:crypto').createHash('sha256').update(bytes).digest('hex');
 const manifest={launchAsset:{key:'bundle',hash:Buffer.from(sha,'hex').toString('base64url'),url:'https://assets.eascdn.net/fixture'}};
 const part=(name,body)=>'--xyz\r\nContent-Disposition: form-data; name="'+name+'"\r\n\r\n'+JSON.stringify(body)+'\r\n';
 const env=(ext)=>new Response(part('manifest',manifest)+part('extensions',ext)+'--xyz--\r\n',{headers:{'content-type':'multipart/mixed; boundary=xyz'}});
 const m=await decodeManifest(env({assetRequestHeaders:{bundle:{Authorization:'synthetic-fixture'},other:{Authorization:'wrong'}}}));
 let calls=0;
 await verifyBytes(m,sha,async(url,options)=>{
  calls++;
  if(calls===1){assert.equal(options.headers.get('authorization'),'synthetic-fixture');return new Response(null,{status:302,headers:{location:'https://assets.eascdn.net/redirected'}});}
  assert.equal(options.headers,undefined);return new Response(bytes);
 });
 assert.equal(calls,2);
 await assert.rejects(verifyBytes(m,sha,async()=>new Response('denied',{status:403})),/HTTP 403/);
 await assert.rejects(verifyBytes(m,sha,async()=>new Response('wrong')),/hash mismatch/);
 await assert.rejects(decodeManifest(env({assetRequestHeaders:{bundle:{Host:'evil.invalid'}}})),/Unsafe Expo asset header/);
});
