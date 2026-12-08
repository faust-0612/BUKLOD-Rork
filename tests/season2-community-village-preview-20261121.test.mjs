import test from 'node:test';
import assert from 'node:assert/strict';
import history from './helpers/season2-historical-checkout.cjs';
const readHistorical = history.historicalReader('4e26efbacf4c3ea1fe1069eaf31f79fdc52639e6');
import {readFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const read=p=>readFileSync(resolve(root,p),'utf8');
const world=read('src/features/season2/world/Season2DevelopmentMap.tsx');
const guard=readHistorical('src/features/season2/world/GuardedSeason2DevelopmentWorld.tsx');
const village=readHistorical('src/app/season2/community-village.tsx');
const home=readHistorical('src/app/season2/my-world.tsx');
const hotspots=JSON.parse(read('src/features/season2/genesis/genesisApprovedEntryHotspots.json'));
const entry=readHistorical('src/app/buklod-map.tsx');

test('Historical Community Village and My Home have distinct one-tap preview routes',()=>{
 assert.ok(existsSync(resolve(root,'src/app/season2/community-village.tsx')));
 assert.ok(existsSync(resolve(root,'src/app/season2/my-world.tsx')));
 assert.equal(hotspots.hotspots.find(x=>x.id==='my-community').route,'/season2/community-village');
 assert.equal(hotspots.hotspots.find(x=>x.id==='my-house').route,'/season2/my-world');
 assert.match(entry,/<GenesisApprovedEntryMap/);
 assert.match(entry,/router\.push\(route as any\)/);
 assert.match(village,/world="village"/);
 assert.match(home,/world="home"/);
});

test('Separate premium nature scenes preserve real member service destinations',()=>{
 for(const art of ['buklod-community-village-stage1.webp','buklod-my-home-stage1.webp'])
  assert.ok(world.includes(art),art);
 for(const id of ['lot','house','garden','cluster','org','market','bayanihan'])
  assert.ok(world.includes("id:'"+id+"'"),id);
 for(const route of ['/personal-home','/clusters','/profile/buklod-market'])
  assert.ok(world.includes("route:'"+route+"'"),route);
 assert.match(world,/doors\.map/);
 assert.match(world,/router\.push\(door\.route as any\)/);
 assert.equal(hotspots.hotspots.length,9);
});

test('Five progressive construction stages and independent Levels 1–10 preserve a non-authoritative blueprint mode',()=>{
 for(const label of ['Materials','Posts / Foundation','Framework','Structure','Finishing'])
  assert.ok(world.includes(label),label);
 assert.match(world,/clampDevelopmentLevel/);
 assert.match(world,/previewLevels,setPreviewLevels/);
 assert.match(world,/previewStages,setPreviewStages/);
 assert.match(world,/PREVIEW|BLUEPRINT/);
 assert.match(world,/EstateConstructionConsole/);
 assert.match(world,/liveView&&verified/);
 assert.doesNotMatch(world,/(?:supabase|service_role|\.rpc\(|awardBp|claimBp|awardDiamond|sendBp|withdraw|fetch\()/i);
});

test('Historical World deep links enforce login, consent, update, pilot and onboarding',()=>{
 for(const token of ['!isGenesisPreviewBuild()','!session','requiresAcceptance','maintenance_mode',
  'update_required','pilot_access_required','!profile','onboarding'])
  assert.ok(guard.includes(token),token);
 assert.match(world,/router\.replace\('\/buklod-map'/);
 assert.match(world,/getDevelopmentAsset/);
 assert.doesNotMatch(guard,/(?:supabase|awardBp|claimBp|withdraw|\.rpc\()/i);
});

test('Saved MAIN house and village routes redirect to guarded Home without loading the estate workshop',()=>{
 for(const path of [
  'src/app/season2/community-village.tsx',
  'src/app/season2/my-world.tsx',
  'src/app/community-village.tsx',
  'src/features/season2/world/GuardedSeason2DevelopmentWorld.tsx',
 ]){
   const {outputText}=ts.transpileModule(read(path),{compilerOptions:{
     jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,
   }});
   const exports={};
   new Function('exports','require',outputText)(exports,id=>{
     if(id==='expo-router')return {Redirect:'Redirect'};
     if(id==='react/jsx-runtime')return {jsx:(type,props)=>({type,...props})};
     assert.fail(path+' imported a retired or privileged module: '+id);
   });
   for(const world of ['village','home']){
     assert.deepEqual(exports.default({world}),{type:'Redirect',href:'/(tabs)/hub'},path);
   }
 }
});
