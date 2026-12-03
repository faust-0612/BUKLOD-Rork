#!/usr/bin/env bash
set -euo pipefail
export BUKLOD_APP_TARGET=connect EXPO_PUBLIC_BUKLOD_APP_TARGET=connect
export APP_VARIANT=production EXPO_PUBLIC_APP_ENV=production
export CONNECT_EAS_PROJECT_ID=fbc71093-6abb-43e6-9493-14b2c8117df8
unset EAS_BUILD
if [[ "${EAS_BUILD_PROJECT_ID:-}" != "$CONNECT_EAS_PROJECT_ID" ]]; then
  echo CONNECT_READBACK_SKIPPED_WRONG_OR_UNKNOWN_WORKER_PROJECT
  exit 0
fi
node <<'NODE'
const assert=require('node:assert/strict');
const c=require('./app.config.js')({config:{}});
assert.equal(c.extra.eas.projectId,process.env.CONNECT_EAS_PROJECT_ID);
assert.equal(c.extra.appTarget,'connect');
assert.equal(c.extra.appEnvironment,'production');
NODE
npx --yes eas-cli@latest whoami
npx --yes eas-cli@latest channel:view connect-rc-20261203 --json --non-interactive
npx --yes eas-cli@latest channel:view connect-production --json --non-interactive
# Read the exact manifest a real Android binary would request, without
# logging download URLs, embedded environment, or user data.
node <<'NODE'
const assert=require('node:assert/strict');
const project=process.env.CONNECT_EAS_PROJECT_ID;
(async()=>{
const rows=[];
for(const channel of ['connect-rc-20261203','connect-production']){
 for(const runtimeVersion of ['connect-1.0.1','connect-1.0.2']){
  const url=new URL('https://u.expo.dev/'+project);
  url.search=new URLSearchParams({'runtime-version':runtimeVersion,'channel-name':channel,platform:'android'}).toString();
  const res=await fetch(url,{headers:{'expo-protocol-version':'0',accept:'application/json'},signal:AbortSignal.timeout(20000)});
  let data;try{data=await res.json()}catch{throw Error('Non-JSON manifest for '+channel+' '+runtimeVersion+' HTTP '+res.status)}
  if(!res.ok || !data.id){
    if(channel==='connect-production' && (res.status===404 || data.code==='UPDATE_NOT_FOUND')){rows.push({channel,runtimeVersion,status:'no-update',http:res.status});continue;}
    throw Error('Manifest unavailable '+channel+' '+runtimeVersion+' HTTP '+res.status);
  }
  assert.equal(data.runtimeVersion,runtimeVersion);
  assert.equal(data.extra?.expoClient?.extra?.appTarget,'connect');
  assert.equal(data.extra?.expoClient?.extra?.appEnvironment,'production');
  assert.equal(data.extra?.expoClient?.extra?.eas?.projectId,project);
  const group=data.metadata?.updateGroup;
  assert.ok(data.launchAsset?.key && data.launchAsset?.url);
  rows.push({channel,runtimeVersion,updateId:data.id,group:group??null,commit:data.metadata?.gitCommitHash??null,createdAt:data.createdAt});
 }
}
console.log('CONNECT_RC_AND_PRODUCTION_READBACK '+JSON.stringify(rows));
})().catch(e=>{console.error(e.message);process.exitCode=1});
NODE
echo CONNECT_READBACK_ONLY_NO_PRODUCTION_WRITE
