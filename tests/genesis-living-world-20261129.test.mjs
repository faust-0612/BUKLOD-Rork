import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {livingBudget,validActor,sampleActor,sampleWorld} from '../src/features/season2/genesis/genesisLivingWorld.mjs';
const actor={"id":"light-a","assetId":"kenney-flare-01","offsetMs":0,"size":34,"opacity":0.38,"path":[{"x":0.16,"y":0.34,"ms":3500},{"x":0.64,"y":0.22,"ms":4800},{"x":0.83,"y":0.66,"ms":4300}],"clip":{"columns":4,"rows":2,"frames":8,"fps":8},"mirrorX":true};
test('closed paths and sprite atlas selection are deterministic and frame-bounded',()=>{
 assert.equal(validActor(actor),true);
 assert.equal(sampleActor(actor,500).frame,4);
 assert.equal(sampleActor(actor,500).row,1);
 assert.equal(sampleActor(actor,3500).x,.64);
 assert.equal(sampleActor(actor,12600).x,.16);
 assert.equal(sampleActor(actor,8300).flip,true);
 assert.equal(validActor({...actor,path:[]}),false);
 assert.equal(validActor({...actor,path:[null,null]}),false);
 assert.equal(validActor({...actor,clip:{columns:1,rows:1,frames:2,fps:1}}),false);
});
test('adaptive actor budget and depth ordering',()=>{
 const items=Array.from({length:20},(_,i)=>({...actor,id:String(i),offsetMs:i*500}));
 assert.equal(livingBudget('minimal').fps,0);
 assert.deepEqual(sampleWorld(items,100,'minimal'),[]);
 assert.equal(sampleWorld([actor,actor],100,'full').length,1);
 assert.equal(sampleWorld(items,100,'balanced').length,4);
 const frames=sampleWorld(items,100,'full');
 assert.equal(frames.length,8);
 assert.deepEqual(frames.map(x=>x.depth),frames.map(x=>x.depth).sort((a,b)=>a-b));
});
test('real acquired art only; preview, focus, motion, PTT and cleanup guards',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const layer=read('src/features/season2/genesis/GenesisLivingWorldLayer.tsx');
 for(const token of ['kenney-flare-01.webp','isGenesisPreviewBuild()','useFocusEffect','isReduceMotionEnabled','subscribeBuklodPttVoiceActivity','clearInterval(timer)','pointerEvents="none"']) assert.ok(layer.includes(token),token);
 assert.doesNotMatch(layer,/https?:|supabase|router\.push|expo-audio|requestBuklodAudioFocus/);
 assert.match(read('src/features/season2/genesis/GenesisVisuals.tsx'),/<GenesisLivingWorldLayer active=\{active\}/);
 assert.match(read('src/components/BuklodScopeProfilePhoto.tsx'),/<GenesisLivingWorldLayer/);
});
