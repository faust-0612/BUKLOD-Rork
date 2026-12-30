'use strict';
const assert=require('node:assert/strict');
const {isDeepStrictEqual}=require('node:util');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {leanPin:pin,downloadArtifact}=require('./read-genesis-protected-android-artifact.cjs');
const {published:prior}=require('./genesis-release-github.cjs');
const policy=require('./genesis-release-policy.cjs');
const branch='genesis-32-'+pin.bundleSha256.slice(0,12);
const mapping=id=>policy.route(prior.baseId,id,100);
// Exact predecessor from the verified 100% production delivery 52743173692.
const predecessor=Object.freeze({
  name:'genesis-32-7f25416920a8',
  group:'522a236e-4963-4169-bb72-0b155eee3b14',
  updateId:'01a2c6c6-266b-7fed-8a64-b35d5e96ee4d',
  sha:'7f25416920a87d38c1b0e8b9caf44d00c5cd3a37c2f6ba6926c8e8a38533312e'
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
module.exports={current,deliver,predecessor};
