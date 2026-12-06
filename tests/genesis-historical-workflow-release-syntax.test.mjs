import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../.github/workflows/'+p,import.meta.url),'utf8');
test('historical 204 QA uses quoted YAML step title and retains native parity and release gates',()=>{
 const y=read('genesis-library-204-staging-ota-qa.yml');
 assert.match(y,/name: 'Offline bounded source QA: Wall,/);
 assert.match(y,/release\/genesis-library-204-conso-ota-20261122/);
 assert.match(y,/git merge-base --is-ancestor c413c1ec2e23f151af0123cefbd4209fbf612d1f HEAD/);
 assert.match(y,/npm run release:gate/);assert.match(y,/npm run genesis:theme:gate/);assert.match(y,/npx tsc --noEmit/);
});
test('Arena workflow has one complete job sequence and no duplicated corrupt tail',()=>{
 const y=read('arena-premium-godot-blender-dev-qa-20261122.yml');
 assert.equal(y.match(/name: Compile real Godot/g)?.length,1);
 assert.equal(y.match(/name: App-wide DEV QA/g)?.length,1);
 assert.doesNotMatch(y,/^\)" = 70$/m);
 for(const marker of ['BUKLOD_GODOT_SMOKE_PASS','BUKLOD_GODOT_ART_PASS','BUKLOD_GODOT_PREMIUM_SMOKE_PASS','BUKLOD_GODOT_LIBRARY_SMOKE_PASS','BUKLOD_GODOT_LIBRARY_MODES_AUDIO_PASS','BUKLOD_APP_WIDE_SOURCE_QA_PASS'])assert.ok(y.includes(marker));
 assert.match(y,/jest_status=127/);assert.match(y,/exit 1/);
 assert.match(y,/dev\/arena-library-codes-runtime-integration-20261122/);
 assert.match(y,/contents: read/);
});
