#!/usr/bin/env bash
set -Eeuo pipefail
trap 'rc=$?; echo "CONNECT_READBACK_FAILURE line=$LINENO exit=$rc" >&2; exit "$rc"' ERR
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
mkdir -p /tmp/connect-release-readback
npx --yes eas-cli@latest channel:view connect-rc-20261203 --json --non-interactive > /tmp/connect-release-readback/rc-channel.json
if ! npx --yes eas-cli@latest channel:view connect-production --json --non-interactive > /tmp/connect-release-readback/prod-channel.json 2>/tmp/connect-release-readback/prod-channel.err; then
  if grep -Fq 'Could not find channel with the name connect-production' /tmp/connect-release-readback/prod-channel.err /tmp/connect-release-readback/prod-channel.json; then
    echo CONNECT_PRODUCTION_CHANNEL_MISSING
    echo '{}' > /tmp/connect-release-readback/prod-channel.json
  else
    cat /tmp/connect-release-readback/prod-channel.err >&2; exit 1
  fi
fi
node <<'NODE'
const fs=require('node:fs');
for(const name of ['rc','prod']){
 const c=JSON.parse(fs.readFileSync('/tmp/connect-release-readback/'+name+'-channel.json','utf8'));
 console.log('CONNECT_CHANNEL_BASELINE '+JSON.stringify({name:c.name??null,id:c.id??null,branchMapping:c.branchMapping??null,branches:(c.updateBranches??[]).map(b=>({id:b.id,name:b.name}))}));
}
NODE
for runtime in connect-1.0.1 connect-1.0.2; do
  npx --yes eas-cli@latest update:list --branch connect-rc-20261203 --runtime-version "$runtime" --platform android --limit 10 --json --non-interactive > "/tmp/connect-release-readback/$runtime-rc.json"
  node - "$runtime" <<'NODE'
const assert=require('node:assert/strict');
const fs=require('node:fs');
const runtime=process.argv[2];
const v=JSON.parse(fs.readFileSync('/tmp/connect-release-readback/'+runtime+'-rc.json','utf8'));
const rows=Array.isArray(v)?v:v.currentPage??v.updates??[];
const expected='CONNECT_PROD_RC_20261203_666cef7_'+runtime;
const r=rows.find(x=>x.message===expected && (x.runtimeVersion===runtime || x.runtimeVersion===undefined));
assert.ok(r?.group||r?.groupId,'No matching RC group on server');
console.log('CONNECT_EXACT_RC_GROUP '+JSON.stringify({runtime,group:r.group??r.groupId,message:r.message}));
NODE
done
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
  const res=await fetch(url,{headers:{'expo-protocol-version':'0','expo-platform':'android','expo-runtime-version':runtimeVersion,'expo-channel-name':channel,accept:'application/expo+json, application/json'},signal:AbortSignal.timeout(20000)});
  let data;try{data=await res.json()}catch{
    if(channel==='connect-production' && (res.status===404||res.status===204)){rows.push({channel,runtimeVersion,status:'no-update',http:res.status});continue;}
    throw Error('Non-JSON manifest for '+channel+' '+runtimeVersion+' HTTP '+res.status+' content-type '+res.headers.get('content-type'));
  }
  if(!res.ok || !data.id){
    if(channel==='connect-production' && (res.status===404 || res.status===204 || data.code==='UPDATE_NOT_FOUND')){rows.push({channel,runtimeVersion,status:'no-update',http:res.status});continue;}
    throw Error('Manifest unavailable '+channel+' '+runtimeVersion+' HTTP '+res.status);
  }
  assert.equal(data.runtimeVersion,runtimeVersion);
  assert.equal(data.extra?.expoClient?.extra?.appTarget,'connect');
  if(channel==='connect-rc-20261203') assert.equal(data.extra?.expoClient?.extra?.appEnvironment,'production');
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
