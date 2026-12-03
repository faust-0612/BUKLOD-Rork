import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const s=readFileSync(new URL('../scripts/publish-connect-conso-qa-20261203.sh',import.meta.url),'utf8');
const helper=s.slice(s.indexOf('ensure_qa_channel() {'),s.indexOf('\nif [[ "$phase" == all || "$phase" == source ]]'));
for(const scenario of ['exists','missing','race','denied','wrong'])test('QA channel recovery: '+scenario,()=>{
 const dir=mkdtempSync(join(tmpdir(),'connect-qa-'));
 try{
 const mock=`set -euo pipefail
export SCENARIO="$1" ROOT="$2"
npx() {
  case "$3" in
    channel:view)
      if [[ "$SCENARIO" == denied ]]; then echo 'Forbidden' >&2; return 1; fi
      if [[ "$SCENARIO" == exists || -f "$ROOT/created" ]]; then echo '{"name":"connect-optimized-qa"}'; return 0; fi
      echo "Could not find channel with the name $4" >&2; return 1;;
    channel:create)
      echo CREATE
      touch "$ROOT/created"
      if [[ "$SCENARIO" == race ]]; then return 1; fi
      echo '{}';;
    *) return 99;;
  esac
}
${helper}
channel=connect-optimized-qa
if [[ "$SCENARIO" == wrong ]]; then channel=production; fi
ensure_qa_channel "$channel" "$ROOT/channel.json"
`;
 const r=spawnSync('bash',['-c',mock,'test',scenario,dir],{encoding:'utf8'});
 if(['denied','wrong'].includes(scenario)){assert.notEqual(r.status,0);assert.doesNotMatch(r.stdout,/CHANNEL_CREATE/);}
 else {assert.equal(r.status,0,r.stderr);assert.match(r.stdout,scenario==='exists'?/CHANNEL_EXISTS/:/CHANNEL_READY/);}
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('both channels are checked before export and publication is restricted to QA',()=>{
 assert.ok(s.indexOf('ensure_qa_channel connect-optimized-qa')<s.indexOf('npx expo export'));
 assert.match(s,/EAS_BUILD_PROJECT_ID.*CONNECT_EAS_PROJECT_ID/);
 assert.doesNotMatch(s,/channel:edit|channel=connect-production/);
 assert.match(s,/update:view "\$group" --json/);
});
