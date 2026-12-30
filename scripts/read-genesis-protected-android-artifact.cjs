'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {pipeline}=require('node:stream/promises');
const {Readable}=require('node:stream');
const repo='faust-0612/BUKLOD-Rork';
const sha40=/^[a-f0-9]{40}$/;
const digest=/^[a-f0-9]{64}$/;
const acceptDiff=new Set([
  ".buklod/scopes/genesis-github-verifier-20261213.json",
  "scripts/genesis-release-github.cjs",
  '.buklod/scopes/music-1344-genesis-delivery.json',
  '.buklod/scopes/music-1344-qa-baseline.json',
  '.buklod/scopes/genesis-defer-actual-verification-20261213.json',
  '.buklod/scopes/genesis-db-preflight-20261213.json',
  '.buklod/scopes/genesis-session-pooler-20261213.json',
  '.buklod/scopes/genesis-single-receipt-20261213.json',
  '.buklod/scopes/genesis-github-owner-authorization-20261213.json',
  '.buklod/scopes/genesis-provider-monitoring-20261213.json',
  '.github/workflows/engineering-accountability.yml',
  '.github/workflows/genesis-provider-monitoring-qa-20261213.yml',
  'scripts/engineering-regression-gate.mjs',
  'tests/engineering-regression-gate.test.mjs',
  'tests/genesis-release-provider-monitoring.test.cjs',
  'tests/protected-feature-lock.test.mjs',
  '.buklod/scopes/genesis-collector-20261213.json',
  'scripts/db-reconcile/genesis32_collector.sql',
  'scripts/genesis-release-collector.cjs',
  '.buklod/scopes/genesis-main-consolidated-20261207.json',
  '.buklod/scopes/genesis-owner-automation-20261213.json',
  'scripts/genesis-release-verifier.cjs',
  '.buklod/scopes/genesis-verified-web-operator-20261213.json',
  'scripts/genesis-release-web-intake.py',
  'scripts/genesis-release-web.cjs',
  'scripts/verify-genesis-frozen-web-artifact.py',
  'tests/genesis-release-web.test.cjs',
  '.buklod/scopes/genesis-recovery-v2-20261212.json',
  'docs/genesis-release-v2.md',
  'scripts/db-reconcile/compose-genesis-release-v2.mjs',
  'scripts/db-reconcile/genesis_open_discipleship_cutover_candidate.sql',
  'scripts/db-reconcile/genesis_release_compatibility.sql',
  'scripts/db-reconcile/genesis_release_fence.sql',
  'scripts/db-reconcile/genesis_release_v2.sql',
  'scripts/genesis-release-policy.cjs',
  'scripts/genesis-release-store.cjs',
  'tests/genesis-release-database.mjs',
  'tests/genesis-release-v2.sql',
  'tests/genesis-release-v2.test.cjs',

  '.github/workflows/genesis-android-production-promotion.yml',
  'scripts/promote-protected-genesis-android.cjs',
  'scripts/read-genesis-protected-android-artifact.cjs',
  'scripts/verify-genesis-protected-android-archive.py',
  'docs/genesis-protected-android-artifact-release.md',
  'tests/genesis-android-production-promotion.test.cjs',
  '.buklod/scopes/genesis-protected-direct-android-ota-20261206.json'
]);
// Exact, separately approved preservation receipt. No arbitrary backup sources.
const originalPin=Object.freeze({"sourceSha":"c83d6149e610a45cd2ff8a5580c7855b5c79cff8","workflowRunId":49682091675,"artifactId":16946647178,"archiveSha256":"e8c561eb7634e2f826144732f83ac3fc48038e51ff5e2504970d1abd20634be0","bundleSha256":"2452ec5ef238ce59bca0929f1b0cd3b260f4f3e93f2594666918f9ca611428b2"});
const preservationPin=Object.freeze({"workflowRunId":49682773169,"artifactId":16946767543,"archiveSha256":"ef42619643997fe51cf5035761ea3a450e8081bd19001f64b0b26dc8ede964c6","sourceSha":"7161cfb64a0a2ff1d35f1dd4ae97366a11b6115c"});
function preservedIdentity(ota) {
  const p=ota?.preservedArchive;
  return Boolean(p&&typeof p==='object'&&!Array.isArray(p)&&
    Object.keys(p).length===Object.keys(preservationPin).length&&
    Object.entries(preservationPin).every(([k,v])=>p[k]===v)&&
    Object.entries(originalPin).every(([k,v])=>ota[k]===v));
}
function identity(x){
  return Boolean(x&&sha40.test(x.sourceSha||'')&&sha40.test(x.releaseSha||'')&&
    Number.isSafeInteger(x.workflowRunId)&&x.workflowRunId>0&&
    Number.isSafeInteger(x.artifactId)&&x.artifactId>0&&
    digest.test(x.archiveSha256||'')&&digest.test(x.bundleSha256||'')&&(!Object.hasOwn(x,'preservedArchive')||preservedIdentity(x)));
}
function assertDiff(paths) {
  assert.ok(paths.every(p=>acceptDiff.has(p)), 'Artifact source differs from release application files');
}
// Only the reviewed browser reconciliation and export blobs can differ.
// Neither native source nor Expo configuration is exempt from assertDiff.
const webOnly=Object.freeze({
  "tests/classroom-live-web-authority.test.mjs": "593628011bb6a7753d6aa1fb7297b9650449e69078bc3bb8815637594769af5a",
  ".buklod/scopes/genesis-web-classroom-live-20261212.json": "e6397e5fc437803f225a9e84f364e6069746a5abc0eebb94c6b79373642c15d3",
  "src/lib/education/classroomWebAuthority.ts": "66fa0b86e163f05a15df30585d5ac1d45f4161d8b5c31b91448382d0062f8480",
  "src/components/classroom/ClassroomLiveView.web.tsx": "291c7b94c775cb7fecbe374ef04792b2c562829babc7ef60a6001428a9956d62",
  "tests/genesis-release-web-export.test.cjs": "102de62dc015505abc3395532f61129cecbe8972f7461c9f725acc69a460ef33",
  ".buklod/scopes/genesis-web-current-export.json": "45606e937f31ec5c4bc956a06d87eb0e43549adfb2824f5e10d36d4a997ddb0f",
  ".github/workflows/genesis-web-current-export.yml": "f068a80df5567a764ac52cfc95e61060046aa5523018b0497d1ed5cec92dbc30"
});
function verifySourceTree(sourceSha,releaseSha) {
  assert.ok(sha40.test(sourceSha)&&sha40.test(releaseSha));
  const git=(...args)=>execFileSync('git',args,{encoding:'utf8',timeout:45000,stdio:['ignore','pipe','pipe']});
  git('merge-base','--is-ancestor',sourceSha,releaseSha);
  const changed=git('diff','--no-renames','--name-only','-z',sourceSha,releaseSha,'--').split('\0').filter(Boolean);
  assertDiff(changed.filter(file=>{
    if(!Object.hasOwn(webOnly,file))return true;
    const entry=git('ls-tree',releaseSha,'--',file);
    assert(entry.startsWith('100644 blob '),'Expected a regular web file');
    const bytes=execFileSync('git',['show',releaseSha+':'+file],{timeout:15000});
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),webOnly[file],file);
    return false;
  }));
}
const api=(sub)=>'https://api.github.com/repos/'+repo+sub;
function headers(token){
  return {Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'};
}
async function json(sub,token){
  const res=await fetch(api(sub),{headers:headers(token),redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!res.ok)throw Error('GitHub release evidence unavailable: HTTP '+res.status);
  return res.json();
}
const leanPin=Object.freeze({
  "sourceSha": "8281c9660598850b99f6d977c493c827dd48bf66",
  "workflowRunId": 52742303125,
  "artifactId": 18237692054,
  "archiveSha256": "14b454153edc3cc841ad32b8d25971f07cb0ef42b465096dc423588b35c83a6e",
  "bundleSha256": "7f25416920a87d38c1b0e8b9caf44d00c5cd3a37c2f6ba6926c8e8a38533312e"
});
function verifyOriginalRun(ota,run){
  assert.equal(run.id,ota.workflowRunId);
  assert.equal(run.repository?.full_name,repo);
  assert.equal(run.head_repository?.full_name,repo);
  assert.equal(run.head_sha,ota.sourceSha);
  if(run.id===leanPin.workflowRunId){
    for(const [key,value] of Object.entries(leanPin))assert.equal(ota[key],value);
    assert.equal(run.head_branch,'main');
    assert.equal(run.event,'workflow_dispatch');
    assert.equal(run.actor.login,'faust-0612');
    assert.equal(run.triggering_actor.login,'faust-0612');
    assert.equal(run.conclusion,'success');
    assert.equal(run.path.split('@')[0],'.github/workflows/genesis-production-android-rc.yml');
    return;
  }
  assert.equal(run.head_branch,'qa/genesis-206-coordinated-final-20261206');
  assert.ok(['.github/workflows/genesis-206-coordinated-final-export-qa.yml','.github/workflows/genesis-206-coordinated-final-export-qa.yml@refs/heads/qa/genesis-206-coordinated-final-20261206'].includes(run.path),'Wrong exact export workflow');
  assert.equal(run.conclusion,'success');
}
function verifyGitHubIdentity(ota,run,artifact){
  verifyOriginalRun(ota,run);
  assert.equal(artifact.id,ota.artifactId);
  assert.equal(artifact.workflow_run?.id,ota.workflowRunId);
  assert.equal(artifact.workflow_run?.head_sha,ota.sourceSha);
  assert.equal(artifact.name,'genesis-206-exact-android-rc-'+ota.sourceSha);
  assert.equal(artifact.digest,'sha256:'+ota.archiveSha256);
  assert.equal(artifact.expired,false);
}
function verifyPreservedIdentity(ota,originalRun,run,artifact){
  assert.ok(preservedIdentity(ota),'Unapproved preservation identity');
  verifyOriginalRun(ota,originalRun);
  const p=ota.preservedArchive;
  assert.equal(run.id,p.workflowRunId);
  assert.equal(run.repository?.full_name,repo);
  assert.equal(run.head_repository?.full_name,repo);
  assert.equal(run.head_sha,p.sourceSha);
  assert.equal(run.head_branch,'dev/genesis-artifact-preservation-20261212');
  assert.equal(run.event,'push');
  assert.equal(run.conclusion,'success');
  assert.ok(['.github/workflows/genesis-exact-artifact-preservation.yml','.github/workflows/genesis-exact-artifact-preservation.yml@refs/heads/dev/genesis-artifact-preservation-20261212'].includes(run.path),'Wrong preservation workflow');
  assert.equal(artifact.id,p.artifactId);
  assert.equal(artifact.workflow_run?.id,p.workflowRunId);
  assert.equal(artifact.workflow_run?.head_sha,p.sourceSha);
  assert.equal(artifact.name,'genesis-original-16946647178-preservation');
  assert.equal(artifact.digest,'sha256:'+p.archiveSha256);
  assert.equal(artifact.expired,false);
}
function isArchiveHost(raw){
  const u=new URL(raw);
  return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&
    (u.hostname.endsWith('.blob.core.windows.net')||u.hostname.endsWith('.actions.githubusercontent.com'));
}
async function downloadZip(artifactId,archiveSha256,destination,token){
  const download=await fetch(api('/actions/artifacts/'+artifactId+'/zip'),{
    headers:headers(token),redirect:'manual',signal:AbortSignal.timeout(20000)
  });
  const location=download.headers.get('location');
  assert.ok([301,302,303,307,308].includes(download.status)&&location&&isArchiveHost(location),'Unexpected archive download destination');
  const body=await fetch(location,{redirect:'error',signal:AbortSignal.timeout(90000)});
  assert.ok(body.ok&&body.body,'GitHub artifact download failed');
  const max=250*1024*1024;
  const sum=crypto.createHash('sha256');
  let size=0;
  async function* checked(stream){
    for await(const part of stream){
      size+=part.length;
      if(size>max)throw Error('Genesis artifact exceeds size budget');
      sum.update(part);
      yield part;
    }
  }
  await pipeline(Readable.fromWeb(body.body),checked,fs.createWriteStream(destination,{flags:'wx',mode:0o600}));
  assert.equal(sum.digest('hex'),archiveSha256,'Archive bytes differ from reviewed artifact');
}
function unwrapPreserved(wrapper,destination,expectedHash) {
  // Do not extract arbitrary paths, accept only the one pinned archive member.
  execFileSync('python3',['-c',[
    'import hashlib, stat, sys, zipfile',
    'with zipfile.ZipFile(sys.argv[1]) as z:',
    '    entries=z.infolist()',
    '    if len(entries)!=1: raise ValueError("Unexpected preservation entry count")',
    '    item=entries[0]',
    '    if item.filename!="original-16946647178.zip" or stat.S_ISLNK(item.external_attr >> 16) or not 0<item.file_size<=250*1024*1024: raise ValueError("Invalid preserved archive entry")',
    '    h=hashlib.sha256()',
    '    with z.open(item) as source, open(sys.argv[2],"xb") as out:',
    '        for chunk in iter(lambda:source.read(1024*1024),b""):',
    '            h.update(chunk); out.write(chunk)',
    '    if h.hexdigest()!=sys.argv[3]: raise ValueError("Original archive digest mismatch")'
  ].join('\n'),wrapper,destination,expectedHash],{timeout:60000,stdio:['ignore','pipe','pipe']});
}
async function downloadArtifact(ota,dir,token){
  assert.ok(identity(ota),'No exact verified Android artifact identity');
  assert.ok(token,'GitHub Actions read token missing');
  if(ota.workflowRunId===leanPin.workflowRunId){
    const allowed=new Set([".buklod/scopes/genesis-dec30-exact-delivery.json","scripts/read-genesis-protected-android-artifact.cjs","scripts/genesis-lean-release.cjs","scripts/verify-genesis-frozen-web-artifact.py","tests/genesis-release-v2.test.cjs","scripts/genesis-release-web-intake.py","tests/genesis-release-web.test.cjs",".buklod/scopes/genesis-dec30-web-intake-count.json","scripts/promote-protected-genesis-android.cjs",".buklod/scopes/genesis-dec30-web-rollback-baseline.json","scripts/genesis-release-web.cjs",".buklod/scopes/genesis-dec30-web-dual-baseline.json",".buklod/scopes/genesis-dec30-web-immutable-recovery.json"]);
    execFileSync('git',['merge-base','--is-ancestor',leanPin.sourceSha,ota.releaseSha]);
    const diff=execFileSync('git',['diff','--no-renames','--name-only','-z',leanPin.sourceSha,ota.releaseSha,'--'],{encoding:'utf8'});
    assert(diff.split('\0').filter(Boolean).every(file=>allowed.has(file)),'Unexpected change since Android export');
  }else verifySourceTree(ota.sourceSha,ota.releaseSha);
  const destination=path.join(dir,'genesis.zip');
  if(ota.preservedArchive){
    const p=ota.preservedArchive;
    const [originalRun,run,artifact]=await Promise.all([
      json('/actions/runs/'+ota.workflowRunId,token),
      json('/actions/runs/'+p.workflowRunId,token),
      json('/actions/artifacts/'+p.artifactId,token)
    ]);
    verifyPreservedIdentity(ota,originalRun,run,artifact);
    const wrapper=path.join(dir,'preserved.zip');
    await downloadZip(p.artifactId,p.archiveSha256,wrapper,token);
    unwrapPreserved(wrapper,destination,ota.archiveSha256);
  } else {
    const [run,artifact]=await Promise.all([
      json('/actions/runs/'+ota.workflowRunId,token),
      json('/actions/artifacts/'+ota.artifactId,token)
    ]);
    verifyGitHubIdentity(ota,run,artifact);
    await downloadZip(ota.artifactId,ota.archiveSha256,destination,token);
  }
  const out=path.join(dir,'input');
  execFileSync('python3',[path.join(__dirname,'verify-genesis-protected-android-archive.py'),destination,out,ota.sourceSha,ota.bundleSha256],{
    encoding:'utf8',timeout:60000,stdio:['ignore','pipe','pipe']
  });
  return out;
}
module.exports={leanPin,originalPin,preservationPin,verifySourceTree,identity,verifyGitHubIdentity,verifyPreservedIdentity,unwrapPreserved,assertDiff,isArchiveHost,downloadArtifact};
