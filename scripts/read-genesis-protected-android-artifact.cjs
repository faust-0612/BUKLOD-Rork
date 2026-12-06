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
  '.github/workflows/genesis-android-production-promotion.yml',
  'scripts/promote-protected-genesis-android.cjs',
  'scripts/read-genesis-protected-android-artifact.cjs',
  'scripts/verify-genesis-protected-android-archive.py',
  'docs/genesis-protected-android-artifact-release.md',
  'tests/genesis-android-production-promotion.test.cjs',
  '.buklod/scopes/genesis-protected-direct-android-ota-20261206.json'
]);
function identity(x){
  return Boolean(x&&sha40.test(x.sourceSha||'')&&sha40.test(x.releaseSha||'')&&
    Number.isSafeInteger(x.workflowRunId)&&x.workflowRunId>0&&
    Number.isSafeInteger(x.artifactId)&&x.artifactId>0&&
    digest.test(x.archiveSha256||'')&&digest.test(x.bundleSha256||''));
}
function assertDiff(paths) {
  assert.ok(paths.every(p=>acceptDiff.has(p)), 'Artifact source differs from release application files');
}
function verifySourceTree(sourceSha,releaseSha) {
  assert.ok(sha40.test(sourceSha)&&sha40.test(releaseSha));
  const git=(...args)=>execFileSync('git',args,{encoding:'utf8',timeout:45000,stdio:['ignore','pipe','pipe']});
  git('merge-base','--is-ancestor',sourceSha,releaseSha);
  assertDiff(git('diff','--no-renames','--name-only','-z',sourceSha,releaseSha,'--').split('\0').filter(Boolean));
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
function verifyGitHubIdentity(ota,run,artifact){
  assert.equal(run.id,ota.workflowRunId);
  assert.equal(run.repository?.full_name,repo);
  assert.equal(run.head_repository?.full_name,repo);
  assert.equal(run.head_sha,ota.sourceSha);
  assert.equal(run.head_branch,'qa/genesis-206-coordinated-final-20261206');
  assert.ok(['.github/workflows/genesis-206-coordinated-final-export-qa.yml','.github/workflows/genesis-206-coordinated-final-export-qa.yml@refs/heads/qa/genesis-206-coordinated-final-20261206'].includes(run.path),'Wrong exact export workflow');
  assert.equal(run.conclusion,'success');
  assert.equal(artifact.id,ota.artifactId);
  assert.equal(artifact.workflow_run?.id,ota.workflowRunId);
  assert.equal(artifact.workflow_run?.head_sha,ota.sourceSha);
  assert.equal(artifact.name,'genesis-206-exact-android-rc-'+ota.sourceSha);
  assert.equal(artifact.digest,'sha256:'+ota.archiveSha256);
  assert.equal(artifact.expired,false);
}
function isArchiveHost(raw){
  const u=new URL(raw);
  return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&
    (u.hostname.endsWith('.blob.core.windows.net')||u.hostname.endsWith('.actions.githubusercontent.com'));
}
async function downloadArtifact(ota,dir,token){
  assert.ok(identity(ota),'No exact verified Android artifact identity');
  assert.ok(token,'GitHub Actions read token missing');
  verifySourceTree(ota.sourceSha,ota.releaseSha);
  const [run,artifact]=await Promise.all([
    json('/actions/runs/'+ota.workflowRunId,token),
    json('/actions/artifacts/'+ota.artifactId,token)
  ]);
  verifyGitHubIdentity(ota,run,artifact);
  const destination=path.join(dir,'genesis.zip');
  const download=await fetch(api('/actions/artifacts/'+ota.artifactId+'/zip'),{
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
  assert.equal(sum.digest('hex'),ota.archiveSha256,'Archive bytes differ from reviewed artifact');
  const out=path.join(dir,'input');
  execFileSync('python3',[path.join(__dirname,'verify-genesis-protected-android-archive.py'),destination,out,ota.sourceSha,ota.bundleSha256],{
    encoding:'utf8',timeout:60000,stdio:['ignore','pipe','pipe']
  });
  return out;
}
module.exports={identity,verifyGitHubIdentity,assertDiff,isArchiveHost,downloadArtifact};
