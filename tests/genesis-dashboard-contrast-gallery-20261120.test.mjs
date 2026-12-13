import verifyWall from './genesis-wall-backdrop.test.cjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (path) => readFileSync(new URL('../'+path, import.meta.url),'utf8');
test('Genesis surfaces do not cover the moving first-light background with white',()=>{
 const cluster=read('src/components/BuklodClusterHomeCommandCenterImpl.tsx');
 const org=read('src/components/BuklodScopeHomeDashboard.tsx');
 const scope=read('src/app/scope/index.tsx');
 assert.match(cluster,/GENESIS_CLUSTER \? 'transparent' : '#F2F7FD'/);
 assert.match(org,/GENESIS_ORG \? 'transparent' : '#F2F7FD'/);
 assert.match(scope,/backgroundColor: canUserSelectTheme\(\) \? '#F4F9FF' : activeTheme\.headerSurface/);
});
test('Cluster selected panels keep legible text and the card orbital background does not capture gestures', async t => {
 const {default: verifyClusterScope} = await import('./genesis-cluster-scope-contrast.test.cjs');
 await verifyClusterScope(t, 'cloudWhite');
});
test('Cosmic animation is deactivated when unfocused or reduced motion is enabled',()=>{
 const visuals=read('src/features/season2/genesis/GenesisVisuals.tsx');
 const contract=read('src/features/season2/genesis/genesisContract.ts');
 assert.match(visuals,/GenesisAtmosphere active=\{active\}/);
 assert.match(visuals,/GENESIS_GALAXY_IMAGES.nebula/);
 assert.match(visuals,/GENESIS_GALAXY_IMAGES.creation/);
 assert.match(contract,/focused&&c.appActive&&!c.reducedMotion/);
});
test('Owned Galaxy image gallery is statically bundled and only enabled for Genesis',async ()=>{
 const gallery=read('src/features/season2/genesis/genesisGalleryAssets.ts');
 for(const name of ['nebula','creation','earth']) assert.match(gallery,new RegExp('galaxy/'+name+'\\.jpg'));
 await verifyWall(false, 'nightPine');
});
