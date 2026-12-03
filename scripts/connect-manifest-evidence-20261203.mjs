import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {classifyExpoResponse} from './connect-expo-protocol-20261203.mjs';

const project='fbc71093-6abb-43e6-9493-14b2c8117df8';
const rcCommit='666cef7e6f7a41728502ce7f4f5273eecb119a7d';
const channels=['connect-rc-20261203','connect-production'];
const runtimes=['connect-1.0.1','connect-1.0.2'];
async function readManifest(channel,runtime){
 const url=new URL('https://u.expo.dev/'+project);
 url.search=new URLSearchParams({'runtime-version':runtime,'channel-name':channel,platform:'android'}).toString();
 const res=await fetch(url,{headers:{'expo-protocol-version':'1','expo-platform':'android','expo-runtime-version':runtime,'expo-channel-name':channel,accept:'multipart/mixed, application/expo+json, application/json'},signal:AbortSignal.timeout(25000)});
 const outcome=classifyExpoResponse(channel,res.status,res.headers.get('content-type'),await res.text());
 if(outcome.status!=='manifest'){
  assert.equal(channel,'connect-production','RC must return an actual manifest, not '+outcome.status);
  return {channel,runtime,...outcome};
 }
 const data=outcome.manifest;
 assert.equal(data.runtimeVersion,runtime);
 const extra=data.extra?.expoClient?.extra;
 assert.equal(extra?.appTarget,'connect');
 assert.equal(extra?.eas?.projectId,project);
 if(channel==='connect-rc-20261203'){
  assert.equal(extra?.appEnvironment,'production');
  const commit=data.metadata?.gitCommitHash??data.extra?.expoClient?.extra?.gitCommitHash;
  if(commit)assert.ok(rcCommit.startsWith(commit),'RC commit mismatch');
 }
 assert.ok(data.id && data.launchAsset?.key);
 return {channel,runtime,status:'manifest',id:data.id,group:data.metadata?.updateGroup??null,commit:data.metadata?.gitCommitHash??null,environment:extra?.appEnvironment??null,createdAt:data.createdAt??null};
}
const outcomes=await Promise.allSettled(channels.flatMap(channel=>runtimes.map(runtime=>readManifest(channel,runtime))));
const rows=outcomes.map((o,i)=>o.status==='fulfilled'?o.value:{channel:channels[Math.floor(i/2)],runtime:runtimes[i%2],status:'failed',error:String(o.reason?.message??o.reason).slice(0,300)});
const evidence={expectedRcCommit:rcCommit,checkedAt:new Date().toISOString(),rows};
writeFileSync('connect-manifest-evidence.json',JSON.stringify(evidence,null,2));
console.log('CONNECT_MANIFEST_EVIDENCE '+JSON.stringify(evidence));
assert.ok(rows.every(x=>x.status!=='failed'),'One or more manifest requests failed');
assert.ok(rows.filter(x=>x.channel==='connect-rc-20261203').every(x=>x.status==='manifest'),'RC manifest missing');
console.log('CONNECT_MANIFEST_READBACK_PASS_NO_PRODUCTION_WRITE');
