import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {writeFileSync,readFileSync} from 'node:fs';
import {parseChannelView} from './connect-channel-view-parser-20261203.mjs';
import {classifyExpoResponse} from './connect-expo-protocol-20261203.mjs';
const project='fbc71093-6abb-43e6-9493-14b2c8117df8';
const prod='connect-production',rc='connect-rc-20261203';
const prodId='01a2370e-9454-78a6-8736-dc081b9822ba';
const expected=[
 {runtime:'connect-1.0.1',id:'01a23a01-9d41-70bc-978d-b4e1302af951',group:'ad6aaa66-876f-4d98-af48-662034eb042e'},
 {runtime:'connect-1.0.2',id:'01a23a01-fac3-7068-9abf-91640de903fc',group:'80e87d7d-3411-483f-9766-a352a28e367d'}
];
function cli(...args){return execFileSync('npx',['--yes','eas-cli@latest',...args],{encoding:'utf8',timeout:120000,stdio:['ignore','pipe','inherit']});}
function json(...args){return JSON.parse(cli(...args,'--json','--non-interactive'));}
const view=name=>parseChannelView(json('channel:view',name),name);
const evidence={project,sourceCommit:'666cef7e6f7a41728502ce7f4f5273eecb119a7d',channel:prod,deviceVerification:'owner-waived',scope:'message blocking plus supported outgoing-call guard; provider-side legacy incoming-call blocking not included',before:null,source:[],after:[],status:'started'};
const save=()=>writeFileSync('connect-production-activation-receipt.json',JSON.stringify(evidence,null,2));
function singleMapping(channel,branchId){
 const m=typeof channel.branchMapping==='string'?JSON.parse(channel.branchMapping):channel.branchMapping;
 assert.ok(m && Array.isArray(m.data),'Unknown channel mapping');
 assert.equal(m.data.length,1,'Expected a single non-rollout branch mapping');
 assert.equal(channel.branches.length,1);
 assert.equal(channel.branches[0].id,branchId);
 assert.equal(m.data[0].branchId,branchId);
}
async function exactManifest(channel,x){
 const res=await fetch('https://u.expo.dev/'+project,{headers:{'expo-protocol-version':'1','expo-platform':'android','expo-runtime-version':x.runtime,'expo-channel-name':channel,accept:'multipart/mixed, application/expo+json, application/json'},signal:AbortSignal.timeout(20000)});
 const result=classifyExpoResponse(channel,res.status,res.headers.get('content-type'),await res.text());
 assert.equal(result.status,'manifest');
 const m=result.manifest,extra=m.extra?.expoClient?.extra;
 assert.equal(m.id,x.id,'Unexpected OTA update ID');
 assert.equal(m.metadata?.updateGroup,x.group,'Unexpected update group');
 assert.equal(m.runtimeVersion,x.runtime);
 assert.equal(extra?.appTarget,'connect');
 assert.equal(extra?.appEnvironment,'production');
 assert.equal(extra?.eas?.projectId,project);
 assert.ok(m.launchAsset?.key,'Missing launch asset');
 return {runtime:x.runtime,id:m.id,group:x.group,launchAssetKey:m.launchAsset.key};
}
async function verifyProduction(){
 let failure;
 for(let attempt=0;attempt<3;attempt++){
   try{
     const result=await Promise.all(expected.map(x=>exactManifest(prod,x)));
     assert.deepEqual(result,evidence.source,'Production asset mismatch');
     return result;
   }catch(e){failure=e;if(attempt<2)await new Promise(r=>setTimeout(r,3000*(attempt+1)));}
 }
 throw failure;
}
async function main(){
 assert.equal(process.env.CONNECT_EAS_PROJECT_ID,project);
 assert.equal(process.env.BUKLOD_APP_TARGET,'connect');
 assert.equal(process.env.EXPO_PUBLIC_APP_ENV,'production');
 const config=JSON.parse(readFileSync('/tmp/connect-production-config.json','utf8'));
 assert.equal(config.extra.eas.projectId,project);
 assert.equal(config.extra.appTarget,'connect');
 assert.equal(config.extra.appEnvironment,'production');
 assert.equal(config.android.package,'org.mzbministry.buklod.connect');
 const before=view(prod),source=view(rc);
 evidence.before=before;save();
 assert.equal(before.id,prodId);
 assert.equal(before.isPaused,false);
 assert.equal(source.isPaused,false);
 assert.equal(source.branches.length,1);
 assert.equal(source.branches[0].name,rc);
 const branchId=source.branches[0].id;
 singleMapping(source,branchId);
 const mapped=typeof before.branchMapping==='string'?JSON.parse(before.branchMapping):before.branchMapping;
 const already=before.branches.length===1&&before.branches[0].id===branchId;
 if(already)singleMapping(before,branchId);
 else {
  assert.equal(before.branches.length,0,'Production mapping changed; stop rather than overwrite');
  assert.deepEqual(mapped,{data:[],version:0},'Production rollback baseline changed');
 }
 for(const x of expected){
   const v=JSON.parse(cli('update:view',x.group,'--json'));
   const rows=Array.isArray(v)?v:v.updates||[];
   const row=rows.find(r=>r.id===x.id && r.runtimeVersion===x.runtime && r.platform==='android' && (r.group||r.groupId)===x.group);
   assert.ok(row,'Authenticated update identity mismatch');
   assert.equal(row.message,'CONNECT_PROD_RC_20261203_666cef7_'+x.runtime);
   evidence.source.push(await exactManifest(rc,x));
 }
 save();
 console.log('CONNECT_PRODUCTION_PREFLIGHT_PASS '+JSON.stringify(evidence.source));
 // Single mapping change; no recompile, republish, MAIN change or old OTA overwrite.
 if(!already){
   const fresh=view(prod);
   assert.deepEqual(fresh,before,'Production channel changed during preflight');
   evidence.status='activation-attempted';save();
   json('channel:edit',prod,'--branch',rc);
 }
 const current=view(prod);
 assert.equal(current.id,prodId);
 singleMapping(current,branchId);
 assert.equal(current.isPaused,false);
 evidence.after=await verifyProduction();
 evidence.status='verified-live';evidence.activatedAt=new Date().toISOString();save();
 console.log('CONNECT_PRODUCTION_VERIFIED_LIVE '+JSON.stringify({project,channel:prod,branch:rc,updates:evidence.after,deviceVerification:evidence.deviceVerification}));
}
main().catch(e=>{evidence.status='failed-or-unverified';evidence.error=String(e.message).slice(0,500);save();console.error('CONNECT_PRODUCTION_ACTIVATION_UNVERIFIED '+evidence.error);process.exitCode=1});
