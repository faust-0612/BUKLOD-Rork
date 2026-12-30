'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {identity:artifactIdentity,downloadArtifact}=require('./read-genesis-protected-android-artifact.cjs');
const {execFileSync}=require('node:child_process');
const {verifyProductionCheckout}=require('./buklod-season2-production-embargo.cjs');

const runtime='2.0.6-genesis-production-rc', legacy='1.3.2', channel='production';
const app='org.mzbministry.buklod', project='23dad7d0-389a-406e-8dec-08965dab85d8';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const env=process.env;
const expoEnv=()=>Object.fromEntries(Object.entries(env).filter(([k])=>
  /^(PATH|HOME|TMPDIR|CI|EXPO_TOKEN|EXPO_NO_DOTENV|EXPO_NO_TELEMETRY|APP_VARIANT|BUKLOD_APP_TARGET|BUKLOD_GENESIS_PRIVATE_ASSETS|BUKLOD_GENESIS_PRIVATE_FX|BUKLOD_GENESIS_PREMIUM_3D)$/.test(k)||k.startsWith('EXPO_PUBLIC_')));
function parse(raw,label,max=16384) {
  if(typeof raw!=='string'||!raw||raw.length>max)throw Error(label+' missing or oversized');
  try{return JSON.parse(raw);}catch{throw Error(label+' is invalid');}
}
const strip=x=>x.currentPage??x.updates??x;
const cli=(...args)=>parseToolJson(execFileSync('npx',['--yes','eas-cli@21.1.0',...args,'--json',...(args[0]==='update:view'?[]:['--non-interactive'])],{env:expoEnv(),encoding:'utf8',timeout:120000,stdio:['ignore','pipe','pipe']}),'EAS '+args[0]);
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',timeout:10000}).trim();
const genericAssert=(ok,error)=>{if(!ok)throw Error(error);};
function parseToolJson(raw,label) {
  // The pinned Expo commands can prefix the JSON with progress lines. Only
  // accept one structured payload extending through the end of stdout.
  const lines=raw.trim().split(/\r?\n/);
  const start=lines.findIndex(line=>/^[\[{]/.test(line));
  if(start<0)throw Error(label+' did not return JSON');
  try {
    const data=JSON.parse(lines.slice(start).join('\n'));
    if(!data||typeof data!=='object')throw Error('not structured');
    return data;
  } catch {throw Error(label+' returned invalid JSON');}
}
function selectExactPlayProfile() {
  const profile=require('../eas.json').build?.['season2-genesis-production-aab'];
  const flags=profile?.env;
  genericAssert(profile?.channel===channel&&flags&&flags.EXPO_PUBLIC_BUKLOD_GENESIS_PRODUCTION_RC==='true','Expected signed Genesis Play profile');
  for(const [key,value] of Object.entries(flags)) {
    genericAssert(/^(?:APP_VARIANT|BUKLOD_APP_TARGET|BUKLOD_GENESIS_PRIVATE_ASSETS|BUKLOD_GENESIS_PRIVATE_FX|BUKLOD_GENESIS_PREMIUM_3D|EXPO_PUBLIC_[A-Z0-9_]+)$/.test(key)&&typeof value==='string'&&/^[A-Za-z0-9_-]+$/.test(value),'Unexpected Genesis profile environment');
    env[key]=value;
  }
  const result=parseToolJson(execFileSync('npx',['--no-install','expo','config','--type','public','--json'],{env:expoEnv(),encoding:'utf8',timeout:25000,stdio:['ignore','pipe','pipe']}),'Expo config');
  genericAssert(result.runtimeVersion===runtime&&result.android?.package===app&&result.extra?.eas?.projectId===project,'Expo config diverged from signed Genesis Play profile');
}
const backendChecks=Object.freeze(["Wall","SALIKSIK","Academy","AcademyQRStandby","Mentoring","ABAKA","Journal","Utos","Reporting","Notifications","MentoringFinance","MentoringExtendedReversal","AdMob","InstantNavigation","CommunityCoordinator","Rollback"]);
function validateBackendReceipt(ota,backend,releaseSha,now=Date.now()) {
  const isReceiptId=value=>typeof value==='string'&&value===value.trim()&&/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,159}$/.test(value);
  genericAssert(isReceiptId(ota?.backendReceiptId)&&isReceiptId(backend?.receiptId),'Valid prepared backend receipt identifiers required');
  genericAssert(backend?.sourceSha===ota.sourceSha&&backend.releaseSha===releaseSha&&backend.runtime===runtime&&backend.archiveSha256===ota.archiveSha256&&backend.bundleSha256===ota.bundleSha256&&backend.receiptId===ota.backendReceiptId&&backend.state==='release-ready'&&backend.cutoverPhase==='prepared'&&backend.rollbackReady===true&&backend.cutoffDisabled===true&&uuid.test(backend.legacyManifestId||''),'Matching prepared backend, exact bundle, legacy baseline and rollback receipt required');
  genericAssert(backend.evidence&&typeof backend.evidence==='object'&&!Array.isArray(backend.evidence)&&Object.keys(backend.evidence).length===backendChecks.length&&backendChecks.every(k=>typeof backend.evidence[k]==='string'&&/^[a-zA-Z0-9_.:/-]{12,160}$/.test(backend.evidence[k])),'Incomplete coordinated backend evidence');
  const age=now-Date.parse(backend.verifiedAt);
  genericAssert(Number.isFinite(age)&&age>=0&&age<=3600000,'Backend receipt expired');
}
let policy;
function approved() {
  assert.equal(env.GITHUB_EVENT_NAME,'workflow_dispatch');
  assert.equal(env.GITHUB_REF,'refs/heads/main');
  assert.equal(git('rev-parse','HEAD'),env.GITHUB_SHA);
  genericAssert(!git('status','--porcelain','--untracked-files=no'),'Tracked release checkout is dirty');
  if(!['contain','restore'].includes(env.GENESIS_STEP)) genericAssert(env.EXPO_TOKEN,'Expo token missing');
  // The GitHub-native app-only standby path has its own exact owner digest,
  // independently pinned QA and protected read-only audit. Do not require an
  // unrelated economic-season launch record for these limited transitions.
  const githubStandby=Boolean(env.GENESIS_GITHUB_REQUEST);
  let auth=null,packet;
  if(githubStandby){
    genericAssert(require('./buklod-season2-production-embargo.cjs').runtimeEvidence().length>0,'Expected Genesis source');
    packet=require('./genesis-release-github.cjs').request(env);
  }else{
    genericAssert(verifyProductionCheckout({releaseScope:'genesis-main-android-ota-only'}).season2FileCount>0,'Expected Genesis source');
    auth=parse(env.BUKLOD_SEASON2_RELEASE_APPROVAL_JSON,'Protected release approval');
    packet=parse(env.GENESIS_VERIFICATION_PACKET,'Protected verification packet',131072);
  }
  const raw=packet.raw;
  const ota=githubStandby?packet.ota:auth.androidOta, backend=parse(raw,'Protected backend receipt');
  genericAssert(artifactIdentity(ota)&&(githubStandby||ota.releaseSha===env.GITHUB_SHA||backend.executorSha===env.GITHUB_SHA)&&ota.runtime===runtime&&ota.packageName===app&&ota.projectId===project&&ota.channel===channel&&ota.platform==='android','Approved OTA identity does not match this release');
  policy=require('./genesis-release-policy.cjs');
  assert(ota.preservedArchive,'Only exact preserved artifact allowed');
  // enforce checks the pinned journal identity again in the protected job.
  require('./genesis-release-verifier.cjs').enforce(env,raw,ota);
  policy.verify(backend,ota,backendChecks,env.GENESIS_STEP);
  if (githubStandby || auth?.genesisAppOnlySeason1Waiver?.authorized===true) {
    genericAssert(backend.season1RankingsUnchanged===true&&backend.season1PayoutsUnchanged===true,
      'App-only exception requires untouched Season 1 rankings and payouts');
  }
  return {ota,backend,raw};
}
function productionBranch() {
  const c=strip(cli('channel:view',channel,'--limit','1'));
  const m=typeof c.branchMapping==='string'?JSON.parse(c.branchMapping):c.branchMapping;
  genericAssert(!c.isPaused&&m?.data?.length===1&&c.updateBranches?.length>=1,'Unexpected production channel mapping');
  const b=c.updateBranches.find(i=>i.id===m.data[0].branchId);
  genericAssert(b?.name===channel,'Production must retain its existing branch');
  return {id:c.id,branchId:b.id,mapping:m};
}
function expoUrl(raw,originOnly=false) {
  const u=new URL(raw);
  genericAssert(u.protocol==='https:'&&!u.username&&!u.password&&(/(^|\.)(expo\.dev|eascdn\.net|expo\.io)$/.test(u.hostname))&&(!originOnly||u.origin==='https://u.expo.dev'),'Unexpected Expo asset URL');
  return u;
}
const assetHeadersByManifest=new WeakMap();
async function decodeManifest(response) {
  const type=response.headers.get('content-type')||'';
  const body=await response.text();
  const inferred=body.match(/^--([0-9A-Za-z_-]{1,70})\r?\n/);
  if (/^multipart\/(?:mixed|form-data)(?:;|$)/i.test(type)||inferred) {
    const multipart=/^multipart\/(?:mixed|form-data)(?:;|$)/i.test(type)
      ? type.replace(/^multipart\/mixed/i,'multipart/form-data')
      : 'multipart/form-data; boundary='+inferred[1];
    const data=await new Response(body,{headers:{'content-type':multipart}}).formData();
    const parts=data.getAll('manifest');
    genericAssert(parts.length===1,'Expo response must contain exactly one manifest');
    const m=parseToolJson(typeof parts[0]==='string'?parts[0]:await parts[0].text(),'Expo manifest part');
    const extensions=data.getAll('extensions');
    genericAssert(extensions.length<=1,'Duplicate Expo extensions');
    const ext=extensions.length?parseToolJson(typeof extensions[0]==='string'?extensions[0]:await extensions[0].text(),'Expo extensions'):{};
    const supplied=ext.assetRequestHeaders?.[m.launchAsset?.key]??{};
    genericAssert(supplied&&typeof supplied==='object'&&!Array.isArray(supplied),'Invalid Expo asset headers');
    const headers=new Headers();
    for(const [key,value] of Object.entries(supplied)){
      genericAssert(typeof value==='string'&&value.length<=8192&&!/^(host|connection|content-length|transfer-encoding|cookie|proxy-.*)$/i.test(key),'Unsafe Expo asset header');
      headers.set(key,value);
    }
    if(m.launchAsset?.contentType&&!headers.has('accept'))headers.set('accept',m.launchAsset.contentType+', */*');
    assetHeadersByManifest.set(m,headers);
    return m;
  }
  return parseToolJson(body,'Expo manifest');
}
async function manifest(rt,expected=channel) {
  const response=await fetch('https://u.expo.dev/'+project,{headers:{
    'expo-channel-name':channel,'expo-runtime-version':rt,'expo-platform':'android',
    'expo-protocol-version':'1',accept:'multipart/mixed',
  },signal:AbortSignal.timeout(15000)});
  if(response.status===204)return null;
  genericAssert(response.status===200,'Unexpected OTA manifest response '+response.status);
  genericAssert(response.headers.get('expo-manifest-filters')==='branchname="'+expected+'"' ,'Wrong delivered channel branch');
  const m=await decodeManifest(response);
  genericAssert(m.runtimeVersion===rt&&uuid.test(m.id||'')&&m.launchAsset?.hash,'Malformed OTA manifest');
  return m;
}
async function verifyBytes(m,sha,fetchAsset=fetch) {
  genericAssert(m.launchAsset.hash===Buffer.from(sha,'hex').toString('base64url'),'Expo manifest launch hash differs from the reviewed Android bundle');
  let url=expoUrl(m.launchAsset.url),r;
  for(let i=0;i<3;i++){
    r=await fetchAsset(url,{headers:i===0?assetHeadersByManifest.get(m):undefined,redirect:'manual',signal:AbortSignal.timeout(45000)});
    if(![301,302,303,307,308].includes(r.status))break;
    const next=r.headers.get('location');
    genericAssert(next,'Expo asset redirect missing destination');
    url=expoUrl(new URL(next,url).href);
  }
  genericAssert(r.ok,'Could not read Expo-hosted Android bundle: HTTP '+r.status);
  const bytes=Buffer.from(await r.arrayBuffer());
  genericAssert(crypto.createHash('sha256').update(bytes).digest('hex')===sha,'Expo-hosted bundle hash mismatch');
}
async function verifySource(ota) {
  const group=strip(cli('update:view',ota.group));
  genericAssert(Array.isArray(group)&&group.length===1,'Source group must contain only the approved Android OTA');
  const update=group[0];
  genericAssert((!ota.branch||update.branch===ota.branch)&&!update.isRollBackToEmbedded&&update.id===ota.updateId&&update.group===ota.group&&update.runtimeVersion===runtime&&String(update.platform).toLowerCase()==='android','Wrong source channel update');
  const rm=await fetch(expoUrl(update.manifestPermalink,true),{headers:{accept:'multipart/mixed'},redirect:'error',signal:AbortSignal.timeout(15000)});
  genericAssert(rm.ok,'Approved source manifest unavailable');
  const source=await decodeManifest(rm);
  genericAssert(source.runtimeVersion===runtime&&source.id===ota.updateId,'Wrong source manifest');
  await verifyBytes(source,ota.bundleSha256);
}
async function readExistingReceipt() {
  assert.equal(env.GITHUB_EVENT_NAME,'push');
  assert.equal(env.GITHUB_REF,'refs/heads/release/genesis-only-production-promote-20261206');
  genericAssert(env.EXPO_TOKEN,'Expo token missing');
  selectExactPlayProfile();
  const branch='qa-genesis206-unlinked-47604576656';
  const bundleSha256='ac9b52774b9ca50352bf5ed8975fa9ea019a03dee1729d3d81626e4e02d1f257';
  const artifactSourceSha='3a1b7afec7525fa08360c5cbc251e610cde3b7b8';
  const groups=strip(cli('update:list','--branch',branch,'--limit','5'));
  genericAssert(Array.isArray(groups)&&groups.length===1,'Expected one isolated upload group');
  const {group,runtimeVersion,isRollBackToEmbedded}=groups[0];
  genericAssert(uuid.test(group||'')&&!isRollBackToEmbedded,'Expected ordinary isolated OTA');
  if (runtimeVersion!==runtime) {
    console.log('ISOLATED_GENESIS_ARTIFACT_RUNTIME_MISMATCH',JSON.stringify({group,observedRuntime:runtimeVersion==='1.3.2'?'1.3.2':'unexpected',publicationAuthorized:false}));
    throw Error('Isolated upload is not a Genesis-runtime source');
  }
  const details=strip(cli('update:view',group));
  genericAssert(Array.isArray(details)&&details.length===1&&uuid.test(details[0]?.id||''),'Isolated update identity missing');
  const updateId=details[0].id;
  await verifySource({group,updateId,bundleSha256,branch});
  const existing=await manifest(runtime), old=await manifest(legacy);
  genericAssert(!existing&&old,'Production no longer matches the empty Genesis/available legacy baseline');
  console.log('VERIFIED_EXISTING_GENESIS_ARTIFACT',JSON.stringify({group,updateId,runtime,branch,bundleSha256,artifactSourceSha,legacyId:old.id,publicationAuthorized:false}));
}
function routing(b,percent) {
  const c=policy.productionChannel(cli('channel:view',channel,'--limit','10'));
  assert.equal(c.id,b.channelId);
  assert(!c.isPaused);
  const map=typeof c.branchMapping==='string'?JSON.parse(c.branchMapping):c.branchMapping;
  assert.deepEqual(map,policy.route(b.baseId,b.candidateId,percent));
  assert(c.updateBranches.some(x=>x.name===channel&&x.id===b.baseId));
  if(percent) assert(c.updateBranches.some(x=>x.name===policy.branch&&x.id===b.candidateId));
}
async function candidate(b) {
  const view=cli('branch:view',policy.branch,'--limit','2');
  assert.equal(view.name,policy.branch);
  assert.equal(view.currentPage.length,1,'Candidate branch must contain exactly one group');
  const item=view.currentPage[0];
  assert(!item.isRollBackToEmbedded && item.runtimeVersion===runtime);
  const updates=strip(cli('update:view',item.group));
  assert.equal(updates.length,1);
  const observed={group:item.group,updateId:updates[0].id,candidateId:view.id};
  if(b) for(const k of Object.keys(observed)) assert.equal(observed[k],b[k]);
  await verifySource({...observed,branch:policy.branch,bundleSha256:policy.bundle});
  return observed;
}
async function legacyCheck(backend){
  const prior=await manifest(legacy);
  genericAssert(prior&&prior.id===backend.legacyManifestId,'Legacy baseline differs from protected receipt');
  assert.equal(prior.launchAsset.hash,backend.legacyHash);
}
// Read-only protected job. Never call claim() or a channel/update mutation.
async function deliveryAudit(){
  assert.equal(env.GITHUB_JOB,'delivery-audit');
  assert.equal(env.GITHUB_REF,'refs/heads/main');
  assert.equal(env.GITHUB_REF_PROTECTED,'true');
  assert.equal(git('rev-parse','HEAD'),env.GITHUB_SHA);
  policy=require('./genesis-release-policy.cjs');
  const {published:b}=require('./genesis-release-github.cjs');
  selectExactPlayProfile();
  const c=policy.productionChannel(cli('channel:view',channel,'--limit','10'));
  const map=typeof c.branchMapping==='string'?JSON.parse(c.branchMapping):c.branchMapping;
  const percent=[1,10,100].find(n=>require('node:util').isDeepStrictEqual(map,policy.route(b.baseId,b.candidateId,n)));
  assert(percent,'No supported rollout for this candidate');
  routing(b,percent);
  await candidate(b);
  await legacyCheck({legacyManifestId:policy.legacy,legacyHash:'dSE4-h-NpNWWrleZwkdFD6x9ul18TqM4RHTZPceCPsw'});
  if(percent===100){
    const live=await manifest(runtime,policy.branch);
    assert.equal(live?.id,b.updateId);
    await verifyBytes(live,policy.bundle);
  }
  console.log('Verified Expo route and candidate bytes',JSON.stringify({percent,updateId:b.updateId,bundle:policy.bundle,fullReadback:percent===100}));
  const start='2026-12-16T13:37:44.000Z',end=new Date().toISOString();
  const {insights}=cli('update:view',b.group,'--insights','--start',start,'--end',end);
  assert.equal(insights.groupId,b.group);
  const platform=insights.platforms.find(p=>p.updateId===b.updateId&&p.platform.toLowerCase()==='android');
  const {installs,failedInstalls,uniqueUsers}=platform.totals;
  assert([installs,failedInstalls,uniqueUsers].every(n=>Number.isSafeInteger(n)&&n>=0));
  console.log('Expo Android Insights',JSON.stringify({start,end,installs,failedInstalls,uniqueUsers}));
}
async function run() {
  const {ota,backend,raw}=approved();
  const step=env.GENESIS_STEP;
  if(!['contain','recover','restore'].includes(step))
    require('./read-genesis-protected-android-artifact.cjs').verifySourceTree(ota.sourceSha,ota.releaseSha);
  const {claim}=require('./genesis-release-store.cjs');
  const check=()=>policy.verify(backend,ota,backendChecks,step);
  const target=policy.branch;
  const before={[step]:policy.priorPercent(step,backend.directFull===true)};
  const after={one:1,ten:10,full:100};
  // Containment and restoration must not depend on a healthy Expo API.
  if(step==='contain'||step==='restore') { await claim(backend,raw,false); return; }
  selectExactPlayProfile();
  if(step==='recover'){
    assert([1,10,100].includes(backend.percent));
    routing(backend,backend.percent);
    if(env.GENESIS_GITHUB_REQUEST)await candidate(backend);
    const head=cli('branch:view',target,'--limit','1');
    assert(head.id===backend.candidateId&&head.currentPage[0]?.group===backend.group);
    check();
    const finish=await claim(backend,raw,true);
    cli('update:roll-back-to-embedded','--branch',target,'--platform','android',
      '--runtime-version',runtime,'--message','Genesis 32 incident recovery');
    const view=cli('branch:view',target,'--limit','1');
    const entry=view.currentPage[0];
    assert(view.id===backend.candidateId&&entry.isRollBackToEmbedded&&entry.runtimeVersion===runtime);
    routing(backend,backend.percent);
    await legacyCheck(backend);
    finish();
    console.log('Recovery group recorded. Client restoration still required.',entry.group);
    return;
  }
  const scratch=await fs.mkdtemp(path.join(os.tmpdir(),'genesis-ota-'));
  try {
    const input=step==='publish'?await downloadArtifact(ota,scratch,env.GITHUB_TOKEN):null;
    routing(backend,before[step]);
    await legacyCheck(backend);
    if(before[step]===0) assert.equal(await manifest(runtime),null,'Unexpected production Genesis update');
    if(step==='reserve'||step==='publish'){
      await verifySource({group:backend.stagingGroup,updateId:'01a27c3d-e932-789c-9053-0ea0a2a8f818',
        branch:'genesis-conso-206-rc-staging-1344-2452ec5ef238',bundleSha256:policy.bundle});
    } else await candidate(backend);
    if(before[step]>0){
      const h=backend.health;
      const report=cli('update:view',backend.group,'--insights',
        '--start',new Date(h.start).toISOString(),'--end',new Date(h.end).toISOString());
      policy.expoWindow(backend,report.insights);
    }
    if(before[step]===100){
      const live=await manifest(runtime,target);
      assert.equal(live?.id,backend.updateId);
      await verifyBytes(live,ota.bundleSha256);
    }
    assert.deepEqual(approved(),{ota,backend,raw});
    if(step==='web'){
      const {web}=require('./genesis-release-web.cjs');
      const {verifyPendingWeb}=require('./genesis-release-store.cjs');
      return await web({b:backend,cli,claim:()=>claim(backend,raw,true),check:async pending=>{
        check();
        if(pending){
          await verifyPendingWeb(backend,raw);
          routing(backend,100);
          await legacyCheck(backend);
          assert.equal((await manifest(runtime,target))?.id,backend.updateId);
        }
      }});
    }
    const external=step==='publish'||Object.hasOwn(after,step);
    const finish=await claim(backend,raw,external);
    if(!external){
      console.log('Protected transition completed',step,{cutoffActivated:step==='cutoff'});
      return;
    }
    // A durable pending entry blocks every retry, including uncertain writes.
    routing(backend,before[step]);
    check();
    await legacyCheck(backend);
    if(step==='publish'){
      cli('update','--branch',target,'--platform','android','--environment','production',
        '--skip-bundler','--input-dir',input,'--message','BUKLOD Genesis controlled '+ota.sourceSha.slice(0,12));
      console.log('Unlinked candidate',await candidate(null));
      assert.equal(await manifest(runtime),null);
    } else {
      await candidate(backend);
      if(step==='one') assert.equal(await manifest(runtime),null);
      check();
      const args=step==='one'?['--action','create','--branch',target,'--runtime-version',runtime]:['--action','edit'];
      cli('channel:rollout',channel,...args,'--percent',String(after[step]));
      await candidate(backend);
    }
    routing(backend,after[step]??0);
    await legacyCheck(backend);
    finish();
    console.log('Verified branch mapping',JSON.stringify({step,mandatoryUpdateChanged:false}));
  } finally {await fs.rm(scratch,{recursive:true,force:true});}
}
module.exports={deliveryAudit,parseToolJson,decodeManifest,manifest,verifySource,verifyBytes,validateBackendReceipt,backendChecks};
if(require.main===module)(process.argv[2]==='--read-existing-receipt'?readExistingReceipt():run()).catch(err=>{console.error('Genesis promotion stopped:',String(err.message).replace(/https?:\/\/[^\s]+/g,'[URL]'));process.exitCode=1});



function applicationTarget(e) {
  assert.equal(e.GITHUB_WORKFLOW_REF,'faust-0612/BUKLOD-Rork/.github/workflows/genesis-app-delivery.yml@refs/heads/main');
  assert.equal(e.GITHUB_REF_PROTECTED,'true');
  assert.equal(e.GITHUB_EVENT_NAME,'workflow_dispatch');
  assert.equal(e.GITHUB_ACTOR,'faust-0612');
  assert.equal(e.GITHUB_TRIGGERING_ACTOR,e.GITHUB_ACTOR);
  assert(['android','web','lean-android','restore-android'].includes(e.TARGET));
  return e.TARGET;
}
async function webRollbackTarget(baseline,readHash,host,request=fetch,verifyPair){
  const response=await request('https://api.expo.dev/graphql',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
    headers:{Authorization:'Bearer '+env.EXPO_TOKEN,'Content-Type':'application/json'},
    body:JSON.stringify({query:`query GenesisHosting($appId:String!){
      app { byId(appId:$appId){ workerDeploymentAliases(first:50){
        edges { node { url workerDeployment { deploymentIdentifier url } } }
      } } }
    }`,variables:{appId:project}})
  });
  assert(response.ok);
  const result=await response.json();
  assert(!result.errors);
  const matches=result.data.app.byId.workerDeploymentAliases.edges.filter(({node})=>
    new URL(node.url).href==='https://buklod.expo.app/');
  assert.equal(matches.length,1,'Production alias not uniquely identified');
  const {deploymentIdentifier:id,url}=matches[0].node.workerDeployment;
  assert.match(id,/^[a-z0-9-]{4,100}$/);
  if(baseline!==null)assert.equal(await readHash(host(url)+'/'),baseline,'Rollback deployment differs');
  if(verifyPair)await verifyPair(host(url));
  return id;
}
async function webDeploymentInventory(request=fetch){
  const response=await request('https://api.expo.dev/graphql',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
    headers:{Authorization:'Bearer '+env.EXPO_TOKEN,'Content-Type':'application/json'},
    body:JSON.stringify({query:`query GenesisHostingDeploymentInventory($appId:String!){
      app { byId(appId:$appId){ workerDeployments(first:50){
        edges { node { deploymentIdentifier url } }
      } } }
    }`,variables:{appId:project}})
  });
  assert(response.ok,'Expo deployment inventory unavailable');
  const result=await response.json();
  assert(!result.errors,'Expo deployment inventory query rejected');
  const rows=result.data?.app?.byId?.workerDeployments?.edges?.map(x=>x.node);
  assert(Array.isArray(rows)&&rows.length>0&&rows.length<=50,'No bounded deployment inventory');
  return rows;
}
async function deliverApplication(){
  const target=applicationTarget(env);
  const guard=async()=>{
    const response=await fetch('https://api.github.com/repos/faust-0612/BUKLOD-Rork/commits/main',
      {headers:{Authorization:'Bearer '+env.GITHUB_TOKEN},redirect:'error'});
    assert(response.ok && (await response.json()).sha===env.GITHUB_SHA);
    assert.equal(git('rev-parse','HEAD'),env.GITHUB_SHA);
  };
  await guard();
  if(target==='lean-android'||target==='restore-android'){
    selectExactPlayProfile();
    return require('./genesis-lean-release.cjs').deliver({target,guard,project,cli,manifest,verifyBytes,verifySource,legacyCheck});
  }
  execFileSync('python3',['-B','-c',"import runpy; runpy.run_path('scripts/verify-genesis-frozen-web-artifact.py')['verify_source']()"]);
  selectExactPlayProfile();
  if(target==='web'){
    const {readHash,readback,host,waitHosting,webBaseline,webRollbackBaseline,verifyRollbackPair,findHostedRollback}=require('./genesis-release-web.cjs');
    const alias='https://buklod.expo.app';
    const tmp=await fs.mkdtemp(path.join(process.cwd(),'.genesis-host-'));
    try{
      const inventory=JSON.parse(execFileSync('python3',['-B','scripts/genesis-release-web-intake.py',tmp],
        {encoding:'utf8',env:{PATH:env.PATH,GITHUB_TOKEN:env.GITHUB_TOKEN}}));
      const baseline=await readHash(alias+'/');
      if(baseline!==inventory['dist/index.html']){
        assert([webBaseline,webRollbackBaseline].includes(baseline),'Unexpected public Web baseline');
        const routeBefore=await webRollbackTarget(null,readHash,host);
        const rollback=await findHostedRollback(await webDeploymentInventory(),alias,baseline,routeBefore);
        const previous=rollback.id;
        console.log('Verified exact public rollback deployment',previous,'registered',routeBefore);
        const preview=cli('deploy','--export-dir',path.basename(tmp)+'/dist','--environment','production');
        assert.match(preview.identifier,/^[a-z0-9-]{4,100}$/);
        console.log('Preview',preview.identifier);
        const previewOrigin=host(preview.url);
        assert.equal(previewOrigin,'https://buklod--'+preview.identifier+'.expo.app');
        const expected=inventory['dist/index.html'];
        // Immutable preview routing can return a previously observed entrypoint
        // during propagation. Never accept it as the candidate.
        await waitHosting(async()=>{
          const value=await readHash(previewOrigin+'/');
          return [webBaseline,webRollbackBaseline].includes(value)?baseline:value;
        },baseline,expected);
        await readback(previewOrigin,inventory,fetch);
        await guard();
        assert.equal(await readHash(alias+'/'),baseline);
        assert.equal(await webRollbackTarget(null,readHash,host),routeBefore);
        assert.notEqual(previous,preview.identifier);
        if(routeBefore!==previous){
          // Align the provider registry to the exact app already served publicly.
          // No content change: same immutable HTML and bundle were verified above.
          cli('deploy:alias','--prod','--id',previous);
          assert.equal(await webRollbackTarget(baseline,readHash,host),previous);
          await verifyRollbackPair(alias,rollback.origin,[baseline],baseline);
          console.log('Reconciled production rollback registry',previous);
        }
        await guard();
        assert.equal(await webRollbackTarget(baseline,readHash,host),previous);
        assert.equal(await readHash(alias+'/'),baseline);
        try{
          cli('deploy:alias','--prod','--id',preview.identifier);
          await waitHosting(()=>readHash(alias+'/'),baseline,expected);
          await readback(alias,inventory,fetch);
          assert.equal(await webRollbackTarget(expected,readHash,host),preview.identifier);
        }catch(error){
          await guard();
          const current=await webRollbackTarget(null,readHash,host);
          if(current===preview.identifier){
            cli('deploy:alias','--prod','--id',previous);
            await waitHosting(()=>readHash(alias+'/'),expected,baseline);
          }else assert.equal(current,previous,'Alias changed during verification');
          assert.equal(await webRollbackTarget(baseline,readHash,host),previous);
          await verifyRollbackPair(alias,rollback.origin,[baseline],baseline);
          throw error;
        }
      }else{
        await readback(alias,inventory,fetch);
      }
      console.log('Verified production web',alias,inventory['dist/index.html']);
    }finally{await fs.rm(tmp,{recursive:true,force:true});}
    return;
  }
  policy=require('./genesis-release-policy.cjs');
  const {published:b}=require('./genesis-release-github.cjs');
  const old={legacyManifestId:policy.legacy,legacyHash:'dSE4-h-NpNWWrleZwkdFD6x9ul18TqM4RHTZPceCPsw'};
  await candidate(b);
  await legacyCheck(old);
  const c=policy.productionChannel(cli('channel:view',channel,'--limit','10'));
  const map=typeof c.branchMapping==='string'?JSON.parse(c.branchMapping):c.branchMapping;
  if(!require('node:util').isDeepStrictEqual(map,policy.route(b.baseId,b.candidateId,100))){
    await guard();
    routing(b,1);
    cli('channel:rollout',channel,'--action','edit','--percent','100');
  }
  routing(b,100);
  await legacyCheck(old);
  const live=await manifest(runtime,policy.branch);
  assert.equal(live?.id,b.updateId);
  await verifyBytes(live,policy.bundle);
  console.log('Verified production Android',100,b.updateId,policy.bundle);
}
Object.assign(module.exports,{applicationTarget,deliverApplication,webRollbackTarget,webDeploymentInventory});
