'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {verifyProductionCheckout}=require('./buklod-season2-production-embargo.cjs');
const {hash}=require('./genesis-release-policy.cjs');
const alias='https://buklod.expo.app';
// Observed public web index in protected delivery 52744137943 before any alias mutation.
const webBaseline='bd3570bfd9e1a4596271468dada5cb0f18d6e23f177e7fd56d79dccaee13c3ac';
// Immutable predecessor observed in protected delivery 52744758353.
const webRollbackBaseline='6431b75d5a3e6fc2aa47c6ceb68c573c2222805f567fc784392f1ad78b2c603b';
const source='663b7211d686a47e46075794338ddb03ee2dac67';
const digest='1703b59e8dc29acaa08b9795ed908c58663a3f9a71b03f7b537dbc6da22d532d';
const hex=/^[0-9a-f]{64}$/;
const deployment=/^[a-z0-9-]{4,100}$/;
function host(raw) {
  const u=new URL(raw);
  assert(/^https:\/\/[a-z0-9-]+\.expo\.app$/.test(u.origin) && !u.username && !u.password &&
    u.pathname==='/' && !u.search && !u.hash && u.origin!==alias,'Unexpected hosting address');
  return u.origin;
}
function webApproval(b,raw) {
  assert(b.action==='web' && b.webArtifact===17127262099 && b.webDigest===digest && b.webSource===source);
  assert.equal(hash(raw),b.webApprovalDigest);
  const auth=JSON.parse(raw);
  assert.match(b.executorSha,/^[a-f0-9]{40}$/);
  assert.equal(auth.sourceSha,b.executorSha);
  assert.equal(auth.webArtifactId,b.webArtifact);
  assert.equal(auth.webArchiveSha256,digest);
  assert.equal(auth.webSourceSha,source);
  assert.equal(auth.productionScope,'season2');
  assert.equal(auth.webProductionAuthorized,true);
  assert.equal(auth.genesisAppOnlySeason1Waiver,undefined);
  assert(b.cutoffVerified===true && b.webSecurityVerified===true && b.webContractsVerified===true);
  assert.match(b.baselineIndex,hex);
  assert.match(b.baselineId,deployment);
  host(b.baselineUrl);
}
async function readHash(url,read=fetch) {
  const res=await read(url,{redirect:'error',signal:AbortSignal.timeout(30000),
    headers:{'cache-control':'no-cache','accept-encoding':'identity'}});
  assert.equal(res.status,200,'Hosted file unavailable');
  const h=crypto.createHash('sha256');
  let size=0;
  for await(const bytes of res.body){
    size+=bytes.length;
    assert(size<=128*1024*1024);
    h.update(bytes);
  }
  return h.digest('hex');
}
async function rollbackIndex(origin,read){
  const response=await read(origin+'/',{redirect:'error',signal:AbortSignal.timeout(30000),
    headers:{'cache-control':'no-cache','accept-encoding':'identity'}});
  assert.equal(response.status,200,'Rollback index unavailable');
  const chunks=[];let size=0;
  for await(const bytes of response.body){
    size+=bytes.length;assert(size<=2*1024*1024,'Rollback index budget exceeded');chunks.push(Buffer.from(bytes));
  }
  const raw=Buffer.concat(chunks);
  const scripts=new Set();
  for(const match of raw.toString('utf8').matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)){
    const u=new URL(match[1],origin+'/');
    if(u.pathname.startsWith('/_expo/static/js/web/')&&u.pathname.endsWith('.js')){
      assert.equal(u.origin,origin,'Cross-origin rollback bundle');
      assert(!u.search&&!u.hash,'Unexpected rollback bundle URL');
      scripts.add(u.pathname);
    }
  }
  assert(scripts.size,'Rollback app bundle absent');
  return {sha:crypto.createHash('sha256').update(raw).digest('hex'),scripts:[...scripts].sort()};
}
// Both separately observed exact HTML bytes must lead to the same hosted app
// bundle before an alias whose HTML differs from its provider target may move.
async function verifyRollbackPair(publicOrigin,immutableOrigin,publicHashes,immutableHash,read=fetch){
  const [live,old]=await Promise.all([rollbackIndex(publicOrigin,read),rollbackIndex(immutableOrigin,read)]);
  assert(publicHashes.includes(live.sha),'Public rollback baseline changed');
  assert.equal(old.sha,immutableHash,'Immutable rollback baseline changed');
  assert.deepEqual(live.scripts,old.scripts,'Public and immutable rollback app bundles differ');
  for(const route of old.scripts){
    const [a,b]=await Promise.all([readHash(publicOrigin+route,read),readHash(immutableOrigin+route,read)]);
    assert.equal(a,b,'Rollback bundle bytes differ');
  }
}
// Recover only an immutable deployment whose public URL, exact index and JS
// bytes reproduce the currently served, previously verified public baseline.
// The inventory comes from this project's authenticated Expo API.
async function findHostedRollback(rows,publicOrigin,expected,preferred,read=fetch){
  assert(Array.isArray(rows)&&rows.length>0&&rows.length<=50,'Invalid deployment inventory');
  assert.match(expected,hex,'Invalid rollback baseline hash');
  const seen=new Set();
  const candidates=rows.map(row=>{
    const id=row.deploymentIdentifier;
    assert.match(id,deployment);
    assert(!seen.has(id),'Duplicate deployment ID');seen.add(id);
    const origin=host(row.url);
    assert.equal(origin,'https://buklod--'+id+'.expo.app','Deployment URL does not bind ID');
    return {id,origin};
  });
  candidates.sort((a,b)=>Number(b.id===preferred)-Number(a.id===preferred));
  // Inspect one index at a time and stop at the first exact content match.
  // Do not download every historical JS bundle.
  for(const candidate of candidates){
    let index;
    try{index=await rollbackIndex(candidate.origin,read)}catch{continue}
    if(index.sha!==expected)continue;
    await verifyRollbackPair(publicOrigin,candidate.origin,[expected],expected,read);
    return candidate;
  }
  throw Error('No immutable deployment reproduces the exact verified public Web baseline');
}
async function waitHosting(read,previous,expected,pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
  for(let attempt=0;attempt<=24;attempt++){
    const actual=await read();
    if(actual===expected)return;
    assert.equal(actual,previous,'Unrecognized live entrypoint');
    if(attempt<24)await pause(5000);
  }
  throw Error('Production alias did not converge');
}
async function readback(origin,inventory,read=fetch){
  const queue=Object.entries(inventory).filter(([name])=>name==='dist/index.html' ||
    (name.startsWith('dist/_expo/static/js/web/') && name.endsWith('.js')));
  assert(queue.length>=2 && inventory['dist/index.html'],'Missing web entrypoints');
  for(const [name,d] of queue){
    assert.match(d,hex);
    const segments=name.split('/').slice(1);
    assert(segments.every(s=>s && s!=='.' && s!=='..' && !s.includes('\\')));
    const route=name==='dist/index.html'?'/':'/'+segments.map(encodeURIComponent).join('/');
    assert.equal(await readHash(origin+route,read),d,'Hosted Web bytes differ');
  }
}
async function baseline(b,read){
  assert.equal(await readHash(host(b.baselineUrl)+'/',read),b.baselineIndex,'Rollback baseline unavailable');
  assert.equal(await readHash(alias+'/',read),b.baselineIndex,'Production alias moved');
}
async function promote({b,inventory,dir,cli,check,read=fetch}) {
  await baseline(b,read);
  await check();
  const preview=cli('deploy','--export-dir',dir,'--environment','production');
  assert.match(preview.identifier,deployment);
  assert(preview.identifier!==b.baselineId && !preview.production);
  const url=host(preview.url);
  assert.notEqual(url,host(b.baselineUrl));
  await readback(url,inventory,read);
  await baseline(b,read);
  await check();
  const live=cli('deploy:alias','--prod','--id',preview.identifier);
  assert.equal(live.identifier,preview.identifier);
  assert.equal(host(live.url),url);
  assert.equal(new URL(live.production.url).href,alias+'/');
  await readback(alias,inventory,read);
  return {deployment:preview.identifier,rollback:b.baselineId,alias};
}
async function web({b,cli,check,claim}){
  const env=process.env;
  const raw=env.GENESIS_WEB_APPROVAL_JSON;
  webApproval(b,raw);
  const guard=async(pending=false)=>{
    await check(pending);
    verifyProductionCheckout({detachedApprovalJson:raw});
    const r=await fetch('https://api.github.com/repos/faust-0612/BUKLOD-Rork/commits/main',{
      redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+env.GITHUB_TOKEN}});
    assert(r.ok && (await r.json()).sha===b.executorSha,'MAIN advanced');
  };
  await guard();
  const tmp=await fs.mkdtemp(path.join(process.cwd(),'.genesis-host-'));
  try{
    const inventory=JSON.parse(execFileSync('python3',['-B','scripts/genesis-release-web-intake.py',tmp],
      {timeout:180000,encoding:'utf8',stdio:'pipe',env:{PATH:env.PATH,GITHUB_TOKEN:env.GITHUB_TOKEN}}));
    assert.equal(Object.keys(inventory).length,433);
    await guard();
    const finish=await claim();
    const result=await promote({b,inventory,dir:path.basename(tmp)+'/dist',cli,check:()=>guard(true)});
    await guard(true);
    finish();
    console.log('Verified Genesis Web alias and entrypoints',JSON.stringify(result));
  } finally {await fs.rm(tmp,{recursive:true,force:true});}
}
module.exports={web,promote,webApproval};
Object.assign(module.exports,{readHash,readback,host,waitHosting,webBaseline,webRollbackBaseline,verifyRollbackPair,findHostedRollback});
