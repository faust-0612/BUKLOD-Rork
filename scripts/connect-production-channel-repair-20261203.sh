#!/usr/bin/env bash
set -Eeuo pipefail
trap 'rc=$?; echo "CONNECT_PROD_CHANNEL_FAILURE line=$LINENO exit=$rc" >&2; exit "$rc"' ERR
export BUKLOD_APP_TARGET=connect EXPO_PUBLIC_BUKLOD_APP_TARGET=connect
export APP_VARIANT=production EXPO_PUBLIC_APP_ENV=production
export CONNECT_EAS_PROJECT_ID=fbc71093-6abb-43e6-9493-14b2c8117df8
unset EAS_BUILD
if [[ -n "${EAS_BUILD_PROJECT_ID:-}" && "$EAS_BUILD_PROJECT_ID" != "$CONNECT_EAS_PROJECT_ID" ]]; then
  echo CONNECT_PRODUCTION_REPAIR_SKIPPED_WRONG_PROJECT
  exit 0
fi
node <<'NODE'
const assert=require('node:assert/strict');
const c=require('./app.config.js')({config:{}});
assert.equal(c.extra.eas.projectId,process.env.CONNECT_EAS_PROJECT_ID);
assert.equal(c.extra.appTarget,'connect');
assert.equal(c.extra.appEnvironment,'production');
NODE
mkdir -p /tmp/connect-prod-channel
npx --yes eas-cli@latest whoami
# Exact RC receipts from successful GitHub manifest evidence, not "latest".
npx --yes eas-cli@latest update:view ad6aaa66-876f-4d98-af48-662034eb042e --json > /tmp/connect-prod-channel/rc-101.json
npx --yes eas-cli@latest update:view 80e87d7d-3411-483f-9766-a352a28e367d --json > /tmp/connect-prod-channel/rc-102.json
node <<'NODE'
const assert=require('node:assert/strict'),fs=require('node:fs');
for(const [suffix,runtime,group,id] of [['101','connect-1.0.1','ad6aaa66-876f-4d98-af48-662034eb042e','01a23a01-9d41-70bc-978d-b4e1302af951'],['102','connect-1.0.2','80e87d7d-3411-483f-9766-a352a28e367d','01a23a01-fac3-7068-9abf-91640de903fc']]){
 const obj=JSON.parse(fs.readFileSync('/tmp/connect-prod-channel/rc-'+suffix+'.json','utf8'));
 const rows=Array.isArray(obj)?obj:(obj.updates||[]);
 const row=rows.find(r=>r.id===id && r.runtimeVersion===runtime && r.platform==='android' && (r.group||r.groupId)===group);
 assert.ok(row,'RC identity mismatch '+runtime);
 if(row.gitCommitHash)assert.ok('666cef7e6f7a41728502ce7f4f5273eecb119a7d'.startsWith(row.gitCommitHash),'Unexpected RC commit');
 console.log('CONNECT_RC_AUTHENTICATED '+JSON.stringify({id,group,runtime,message:row.message??null}));
}
NODE
# Never reinterpret permission, authentication, or network errors as absence.
if npx --yes eas-cli@latest channel:view connect-production --json --non-interactive > /tmp/connect-prod-channel/production.json 2>/tmp/connect-prod-channel/channel.err; then
  echo CONNECT_PRODUCTION_CHANNEL_EXISTS
else
  if ! grep -Fq 'Could not find channel with the name connect-production' /tmp/connect-prod-channel/channel.err /tmp/connect-prod-channel/production.json; then
    cat /tmp/connect-prod-channel/channel.err >&2
    exit 1
  fi
  # Do not attach a previously populated branch by creating a channel.
  if npx --yes eas-cli@latest branch:view connect-production --json --non-interactive > /tmp/connect-prod-channel/branch.json 2>/tmp/connect-prod-channel/branch.err; then
    echo 'Existing same-name branch requires inspection before channel creation' >&2
    exit 1
  elif ! grep -Eiq '(could not find|does not exist|not found).*branch|branch.*(could not be found|not found|does not exist)' /tmp/connect-prod-channel/branch.err /tmp/connect-prod-channel/branch.json; then
    cat /tmp/connect-prod-channel/branch.err >&2
    exit 1
  fi
  # Empty new channel only; never repoint an existing channel or publish.
  npx --yes eas-cli@latest channel:create connect-production --json --non-interactive > /tmp/connect-prod-channel/created.json
  npx --yes eas-cli@latest channel:view connect-production --json --non-interactive > /tmp/connect-prod-channel/production.json
  echo CONNECT_PRODUCTION_CHANNEL_CREATED
fi
node --input-type=module <<'NODE'
import {readFileSync,writeFileSync} from 'node:fs';
import {parseChannelView} from './scripts/connect-channel-view-parser-20261203.mjs';
const raw=JSON.parse(readFileSync('/tmp/connect-prod-channel/production.json','utf8'));
const parsed=parseChannelView(raw);
const summary={...parsed,branches:parsed.branches.map(({id,name,latestUpdateGroup})=>({id,name,latestUpdateGroupId:latestUpdateGroup?.group??latestUpdateGroup?.id??null}))};
console.log('CONNECT_PRODUCTION_CHANNEL_BASELINE '+JSON.stringify(summary));
writeFileSync('connect-production-channel-baseline.json',JSON.stringify(summary,null,2));
NODE
# Log only response status and recognized error codes. Do not emit URLs or manifest assets.
node <<'NODE'
(async()=>{
 for(const runtime of ['connect-1.0.1','connect-1.0.2']){
  const r=await fetch('https://u.expo.dev/'+process.env.CONNECT_EAS_PROJECT_ID,{headers:{'expo-protocol-version':'1','expo-platform':'android','expo-runtime-version':runtime,'expo-channel-name':'connect-production',accept:'multipart/mixed, application/expo+json, application/json'},signal:AbortSignal.timeout(20000)});
  const ct=r.headers.get('content-type')||'';
  let errorCode=null,errorMessage=null;
  if(!r.ok&&ct.includes('json')){
    const j=await r.json().catch(()=>null);
    errorCode=typeof j?.code==='string'?j.code:null;
    errorMessage=typeof j?.message==='string'?j.message.slice(0,250):typeof j?.error==='string'?j.error.slice(0,250):null;
  }
  console.log('CONNECT_PRODUCTION_ENDPOINT '+JSON.stringify({runtime,http:r.status,contentType:ct.split(';')[0],errorCode,errorMessage}));
 }
})().catch(e=>{console.error(e.message);process.exitCode=1});
NODE
echo CONNECT_CHANNEL_REPAIR_FINISHED_NO_OTA_PUBLISH
