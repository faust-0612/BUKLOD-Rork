'use strict';
const assert=require('node:assert/strict');
const {isDeepStrictEqual}=require('node:util');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {leanPin:pin,downloadArtifact}=require('./read-genesis-protected-android-artifact.cjs');
const {published:prior}=require('./genesis-release-github.cjs');
const policy=require('./genesis-release-policy.cjs');
const branch='genesis-32-'+pin.bundleSha256.slice(0,12);
const mapping=id=>policy.route(prior.baseId,id,100);
// Exact predecessor from the verified 100% production delivery 52794332592.
const predecessor=Object.freeze({
  name:'genesis-32-3b0549a31346',
  group:'3617eeef-fce9-4745-a747-25acc4e7260e',
  updateId:'01a2c7d6-7111-7041-a972-b5ee3ec46331',
  sha:'3b0549a313467a672ece746671db7e6931569adf8b86cb2ad6ae8486c1988e78'
});
function current(response,old,next){
  const c=policy.productionChannel(response);
  assert.equal(c.id,prior.channelId);
  const map=typeof c.branchMapping==='string'?JSON.parse(c.branchMapping):c.branchMapping;
  const match=[old,next].find(b=>b&&isDeepStrictEqual(mapping(b.id),map));
  assert(match,'Production routing changed');
  assert(c.updateBranches.some(x=>x.name==='production'&&x.id===prior.baseId));
  assert(c.updateBranches.some(x=>x.name===match.name&&x.id===match.id));
  return match;
}
async function graphql(query,variables){
  const response=await fetch('https://api.expo.dev/graphql',{method:'POST',redirect:'error',
    signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+process.env.EXPO_TOKEN,'Content-Type':'application/json'},
    body:JSON.stringify({query,variables})});
  assert(response.ok,'Expo API unavailable');
  const result=await response.json();
  assert(!result.errors && result.data,'Expo rejected operation');
  return result.data;
}
async function move(id){
  const result=await graphql(`mutation UpdateChannelBranchMapping($channelId:ID!,$branchMapping:String!){
    updateChannel { editUpdateChannel(channelId:$channelId,branchMapping:$branchMapping){id} }
  }`,{channelId:prior.channelId,branchMapping:JSON.stringify(mapping(id))});
  assert.equal(result.updateChannel.editUpdateChannel.id,prior.channelId);
}
// The protected runner can read both signed archives. Check the compiled
// candidate before uploading or moving the production channel.
function verifyEventDisplay(bytes,platform) {
  for (const marker of ['Infinix HOT 60i 5G','Planned grand prize','Not open yet',
    'get_my_mzb_anniversary_2027_v1','get_my_buklod_bible_month_2027_v1',
    'save_my_mzb_2027_prize_choice_v1','PUBLISH PRIZE NOTICE','KEEP ORIGINAL TERMS',
    'ACCEPT PHONE PROPOSAL','WITHDRAW FROM GIVEAWAY','APPLY AGREED CHANGE',
    'No response means no consent.','/events/mzb-anniversary','/faith/bible-month']) {
    assert(bytes.includes(marker)||bytes.includes(Buffer.from(marker,'utf16le')),
      platform+' event display missing '+marker);
  }
}
async function verifyCompiledPair(android) {
  const {execFileSync}=require('node:child_process');
  const root=await fs.mkdtemp(path.join(process.cwd(),'.genesis-host-'));
  try {
    const meta=JSON.parse(await fs.readFile(path.join(android,'metadata.json'),'utf8'));
    // The existing archive validator has already checked this bundle path and hash.
    const bundle=await fs.readFile(path.join(android,meta.fileMetadata.android.bundle));
    assert.equal(policy.hash(bundle),pin.bundleSha256);
    verifyEventDisplay(bundle,'Android');
    const inventory=JSON.parse(execFileSync('python3',['-B','scripts/genesis-release-web-intake.py',root],
      {encoding:'utf8',env:{PATH:process.env.PATH,GITHUB_TOKEN:process.env.GITHUB_TOKEN}}));
    const scripts=Object.keys(inventory).filter(name=>name.startsWith('dist/_expo/static/js/web/')&&name.endsWith('.js'));
    const bytes=await Promise.all(scripts.map(async name=>{
      const data=await fs.readFile(path.join(root,name));
      assert.equal(policy.hash(data),inventory[name]);
      return data;
    }));
    verifyEventDisplay(Buffer.concat(bytes),'Web');
    for(const contract of ['character-release-contract','game-kingdom-release-contract']) {
      execFileSync(process.execPath,['scripts/'+contract+'.mjs','--dist',path.join(root,'dist')],
        {stdio:'inherit',env:{PATH:process.env.PATH}});
    }
    const {webRollbackTarget,webDeploymentInventory}=require('./promote-protected-genesis-android.cjs');
    const {readHash,host,webBaseline,webRollbackBaseline,findHostedRollback}=require('./genesis-release-web.cjs');
    const alias='https://buklod.expo.app';
    const baseline=await readHash(alias+'/');
    assert([webBaseline,webRollbackBaseline].includes(baseline),'Unexpected public Web baseline');
    const registered=await webRollbackTarget(null,readHash,host);
    const rollback=await findHostedRollback(await webDeploymentInventory(),alias,baseline,registered);
    console.log('Verified prior web rollback',rollback.id,baseline);
    console.log('Verified compiled event pair',pin.sourceSha,pin.bundleSha256,
      inventory['dist/index.html'],Object.keys(inventory).length,scripts.length);
  } finally { await fs.rm(root,{recursive:true,force:true}); }
}
async function deliver({target,guard,project,cli,manifest,verifyBytes,verifySource,legacyCheck}){
  const rollback=target==='restore-android';
  assert(rollback||target==='lean-android');
  const lookup=async(name=branch)=> (await graphql(`query ViewBranch($appId:String!,$name:String!){
    app { byId(appId:$appId){updateBranchByName(name:$name){id name}} }
  }`,{appId:project,name})).app.byId.updateBranchByName;
  const previous=await lookup(predecessor.name);
  assert(previous && previous.name===predecessor.name && previous.id && previous.id!==prior.baseId && previous.id!==prior.candidateId,'Verified predecessor not found');
  const old={...predecessor,id:previous.id};
  const route=next=>current(cli('channel:view','production','--limit','10'),old,next);
  const legacy=()=>legacyCheck({legacyManifestId:policy.legacy,legacyHash:'dSE4-h-NpNWWrleZwkdFD6x9ul18TqM4RHTZPceCPsw'});
  const check=async b=>{
    const view=cli('branch:view',b.name,'--limit','2');
    assert.equal(view.id,b.id);
    assert.equal(view.name,b.name);
    assert.equal(view.currentPage.length,1);
    const item=view.currentPage[0];
    assert.equal(item.runtimeVersion,policy.runtime);
    assert(!item.isRollBackToEmbedded);
    if(b===old)assert.equal(item.group,predecessor.group);
    const details=cli('update:view',item.group);
    const updates=details.currentPage??details.updates??details;
    assert.equal(updates.length,1);
    b.updateId??=updates[0].id;
    await verifySource({branch:b.name,group:item.group,updateId:b.updateId,bundleSha256:b.sha});
    console.log('Verified source',b.name,item.group,b.updateId,b.sha);
  };
  const live=async b=>{
    for(let i=0;;i++){
      try{
        const m=await manifest(policy.runtime,b.name);
        assert.equal(m?.id,b.updateId);
        await verifyBytes(m,b.sha);
        break;
      }catch(error){
        if(i===5)throw error;
        await new Promise(resolve=>setTimeout(resolve,5000));
      }
    }
    await legacy();
    console.log('Verified production Android 100',b.name,b.updateId,b.sha);
  };
  await check(old);
  await legacy();
  let found=await lookup();
  if(!found){
    assert.equal(route(null),old);
    await live(old);
    if(rollback)return;
    const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'lean-rc-'));
    try{
      const input=await downloadArtifact({...pin,releaseSha:process.env.GITHUB_SHA},tmp,process.env.GITHUB_TOKEN);
      await verifyCompiledPair(input);
      await guard();
      assert.equal(route(null),old);
      assert.equal(await lookup(),null);
      cli('update','--branch',branch,'--platform','android','--environment','production',
        '--skip-bundler','--input-dir',input,'--message','BUKLOD Genesis lean '+pin.sourceSha.slice(0,12));
      found=await lookup();
    }finally{await fs.rm(tmp,{recursive:true,force:true});}
  }
  assert.equal(found.name,branch);
  assert.notEqual(found.id,old.id);
  const next={...found,sha:pin.bundleSha256};
  const before=route(next),desired=rollback?old:next;
  if(!rollback)await check(next);
  if(before===desired)return live(desired);
  await guard();
  assert.equal(route(next),before);
  try{
    await move(desired.id);
    assert.equal(route(next),desired);
    await live(desired);
  }catch(error){
    if(!rollback && route(next)===next){
      await move(old.id);
      assert.equal(route(next),old);
      await live(old);
    }
    throw error;
  }
}
module.exports={current,deliver,predecessor,verifyEventDisplay};
