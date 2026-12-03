#!/usr/bin/env bash
set -Eeuo pipefail
trap 'rc=$?; echo "CONNECT_PROMOTION_PREP_FAILURE line=$LINENO exit=$rc" >&2; exit "$rc"' ERR
export BUKLOD_APP_TARGET=connect EXPO_PUBLIC_BUKLOD_APP_TARGET=connect
export APP_VARIANT=production EXPO_PUBLIC_APP_ENV=production
export CONNECT_EAS_PROJECT_ID=fbc71093-6abb-43e6-9493-14b2c8117df8
unset EAS_BUILD
test -n "${EXPO_TOKEN:-}"
mkdir -p /tmp/connect-promotion
npx --no-install expo config --type public --json > /tmp/connect-promotion/config.json
node -e "const a=require('node:assert/strict'),c=require('/tmp/connect-promotion/config.json');a.equal(c.android.package,'org.mzbministry.buklod.connect');a.equal(c.extra.eas.projectId,process.env.CONNECT_EAS_PROJECT_ID);a.equal(c.extra.appEnvironment,'production');a.equal(c.extra.appTarget,'connect')"
npx --yes eas-cli@latest whoami
npx --yes eas-cli@latest channel:view connect-production --json --non-interactive > /tmp/connect-promotion/prod-before.json
node --input-type=module <<'NODE'
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseChannelView} from './scripts/connect-channel-view-parser-20261203.mjs';
const c=parseChannelView(JSON.parse(readFileSync('/tmp/connect-promotion/prod-before.json')));
assert.equal(c.id,'01a2370e-9454-78a6-8736-dc081b9822ba');
assert.equal(c.isPaused,false);
const mapping=typeof c.branchMapping==='string'?JSON.parse(c.branchMapping):c.branchMapping;
assert.equal(mapping?.version,0);
assert.deepEqual(mapping?.data,[]);
assert.equal(c.branches.length,0,'Production mapping changed: stop for reconciliation');
console.log('CONNECT_PRODUCTION_UNMAPPED_BASELINE_VERIFIED');
NODE
target=connect-frozen-adced6c-20261203
npx --yes eas-cli@latest branch:create "$target" --json --non-interactive > /tmp/connect-promotion/branch.json
for entry in 'connect-1.0.1|8e6c6803-2160-43ff-a280-84862bfa84de|01a23bb7-eece-7559-8da2-2cfeee8cb5cb' 'connect-1.0.2|60ba126e-182b-4ebb-bb59-5173ade84533|01a23bb8-4627-7a76-800f-ae944b46f03e'; do
 IFS='|' read -r runtime group id <<< "$entry"
 npx --yes eas-cli@latest update:view "$group" --json > "/tmp/connect-promotion/$runtime-source.json"
 node - "$runtime" "$group" "$id" <<'NODE'
const a=require('node:assert/strict'),fs=require('node:fs');
const [runtime,group,id]=process.argv.slice(2);
const v=JSON.parse(fs.readFileSync('/tmp/connect-promotion/'+runtime+'-source.json'));
const rows=Array.isArray(v)?v:(v.updates||[]);
const r=rows.find(x=>x.id===id && x.runtimeVersion===runtime && x.platform==='android' && (x.group||x.groupId)===group);
a.ok(r,'RC source identity mismatch');
a.equal(r.message,'CONNECT_PROD_RC_20261203_adced6c_'+runtime);
if(r.gitCommitHash)a.ok('adced6c5b28a94a67ae92acb7d7c8cd19eb1a433'.startsWith(r.gitCommitHash));
NODE
 # Exact update, no re-bundling. Destination branch has no live channel.
 npx --yes eas-cli@latest update:republish --group "$group" --destination-branch "$target" --non-interactive --json > "/tmp/connect-promotion/$runtime-frozen.json"
 node - "$runtime" "$group" <<'NODE'
const a=require('node:assert/strict'),fs=require('node:fs');
const [runtime,sourceGroup]=process.argv.slice(2);
const v=JSON.parse(fs.readFileSync('/tmp/connect-promotion/'+runtime+'-frozen.json'));
const rows=Array.isArray(v)?v:(v.updates||[]);
const r=rows.find(x=>x.runtimeVersion===runtime&&x.platform==='android');
a.ok(r?.id&&(r.group||r.groupId),'Missing exact frozen group');
console.log('CONNECT_FROZEN_RC_RECEIPT '+JSON.stringify({runtime,sourceGroup,updateId:r.id,group:r.group||r.groupId}));
fs.writeFileSync('/tmp/connect-promotion/'+runtime+'-group',r.group||r.groupId);
NODE
 npx --yes eas-cli@latest update:view "$(cat "/tmp/connect-promotion/$runtime-group")" --json > "/tmp/connect-promotion/$runtime-readback.json"
 node - "$runtime" <<'NODE'
const a=require('node:assert/strict'),fs=require('node:fs'),runtime=process.argv[2];
const group=fs.readFileSync('/tmp/connect-promotion/'+runtime+'-group','utf8');
const v=JSON.parse(fs.readFileSync('/tmp/connect-promotion/'+runtime+'-readback.json'));
a.ok((Array.isArray(v)?v:v.updates||[]).some(x=>x.runtimeVersion===runtime&&x.platform==='android'&&(x.group||x.groupId)===group));
NODE
done
npx --yes eas-cli@latest channel:view connect-production --json --non-interactive > /tmp/connect-promotion/prod-after.json
node --input-type=module <<'NODE'
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseChannelView} from './scripts/connect-channel-view-parser-20261203.mjs';
const get=n=>parseChannelView(JSON.parse(readFileSync('/tmp/connect-promotion/prod-'+n+'.json')));
assert.deepEqual(get('before'),get('after'));
console.log('CONNECT_FROZEN_RC_READY_PRODUCTION_UNCHANGED');
NODE
