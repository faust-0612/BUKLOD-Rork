import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
const dir=new URL('../.github/workflows/',import.meta.url);
test('retired Arena-specific DEV workflow is excluded from coordinated MAIN source',()=>{
 assert.equal(existsSync(new URL('arena-premium-godot-blender-dev-qa-20261122.yml',dir)),false);
});
test('historical 204 gate remains restricted and preserves release checks',()=>{
 const y=readFileSync(new URL('genesis-library-204-staging-ota-qa.yml',dir),'utf8');
 assert.match(y,/name: 'Offline bounded source QA: Wall,/);
 assert.match(y,/release\/genesis-library-204-conso-ota-20261122/);
 assert.match(y,/git merge-base --is-ancestor c413c1ec2e23f151af0123cefbd4209fbf612d1f HEAD/);
 assert.match(y,/npm run release:gate/);assert.match(y,/npm run genesis:theme:gate/);assert.match(y,/npx tsc --noEmit/);
});
