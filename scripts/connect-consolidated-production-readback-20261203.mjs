import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {classifyExpoResponse} from './connect-expo-protocol-20261203.mjs';
const project='fbc71093-6abb-43e6-9493-14b2c8117df8';
const sourceCommit='adced6c5b28a94a67ae92acb7d7c8cd19eb1a433';
const expected=[
 {runtime:'connect-1.0.1',id:'01a23bb7-eece-7559-8da2-2cfeee8cb5cb',group:'8e6c6803-2160-43ff-a280-84862bfa84de'},
 {runtime:'connect-1.0.2',id:'01a23bb8-4627-7a76-800f-ae944b46f03e',group:'60ba126e-182b-4ebb-bb59-5173ade84533'}
];
async function read(channel,expected){
 const res=await fetch('https://u.expo.dev/'+project,{headers:{'expo-protocol-version':'1','expo-platform':'android','expo-runtime-version':expected.runtime,'expo-channel-name':channel,accept:'multipart/mixed, application/expo+json, application/json'},signal:AbortSignal.timeout(20000)});
 const result=classifyExpoResponse(channel,res.status,res.headers.get('content-type'),await res.text());
 assert.equal(result.status,'manifest',channel+' '+expected.runtime+' did not return an OTA');
 const m=result.manifest,extra=m.extra?.expoClient?.extra;
 const observed={channel,runtime:m.runtimeVersion,id:m.id,group:m.metadata?.updateGroup,launchAssetKey:m.launchAsset?.key,createdAt:m.createdAt};
 console.log('CONNECT_OBSERVED_MANIFEST '+JSON.stringify(observed));
 assert.equal(m.id,expected.id,channel+' update identity changed');
 assert.equal(m.metadata?.updateGroup,expected.group);
 assert.equal(m.runtimeVersion,expected.runtime);
 assert.equal(extra?.appTarget,'connect');
 assert.equal(extra?.appEnvironment,'production');
 assert.equal(extra?.eas?.projectId,project);
 assert.ok(m.launchAsset?.key);
 return observed;
}
const evidence={project,sourceCommit,priorActivationRun:47091670947,sourceRun:47097994534,mode:'read-only',deviceVerification:'not-performed-by-this-job',legacyProviderCallBlocking:'not-verified',results:[]};
const pairs=['connect-rc-20261203','connect-production'].flatMap(channel=>expected.map(x=>({channel,x})));
const outcomes=await Promise.allSettled(pairs.map(({channel,x})=>read(channel,x)));
evidence.results=outcomes.map((o,i)=>o.status==='fulfilled'?{status:'verified',...o.value}:{status:'failed',channel:pairs[i].channel,runtime:pairs[i].x.runtime,error:String(o.reason?.message??o.reason).slice(0,500)});
evidence.status='unverified';
try{
 assert.ok(evidence.results.every(x=>x.status==='verified'),'Production or RC exact update identity differs');
 for(const x of expected){
  const source=evidence.results.find(r=>r.channel==='connect-rc-20261203'&&r.runtime===x.runtime);
  const prod=evidence.results.find(r=>r.channel==='connect-production'&&r.runtime===x.runtime);
  assert.equal(prod.launchAssetKey,source.launchAssetKey);
 }
 evidence.status='verified-live';
 console.log('CONNECT_CONSOLIDATED_PRODUCTION_VERIFIED_LIVE '+JSON.stringify(evidence));
}finally{writeFileSync('connect-consolidated-production-receipt.json',JSON.stringify(evidence,null,2));}
