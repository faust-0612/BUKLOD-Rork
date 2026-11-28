import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=p=>readFileSync(new URL('../'+p,import.meta.url));
const scope=JSON.parse(read('.buklod/scopes/genesis-206-safe-conso-20261128.json').toString());
test('Consolidated candidate uses exact selected source blobs',()=>{
 for(const group of Object.values(scope.intake)) for(const [p,sha] of Object.entries(group.blobs)){
  const b=read(p); assert.equal(createHash('sha1').update('blob '+b.length+'\\0'.replace('\\0','\u0000')).update(b).digest('hex'),sha,p);
 }
});
test('No release or shared backend activation authorized',()=>{
 assert.equal(scope.publicationStatus,'SOURCE_CANDIDATE_ONLY_NO_EXPORT_OR_PUBLISH');
 assert.equal(scope.staging.production,false);assert.equal(scope.staging.nativeBuild,false);assert.equal(scope.staging.backendDeploy,false);
 assert.match(read('src/app/games/_layout.tsx').toString(),/if \(isGenesisPreviewBuild\(\)\) return <Redirect/);
 assert.match(read('src/components/points/BuklodPointsRewardsScreen.tsx').toString(),/POINTS_STAGING_READ_ONLY/);
});
