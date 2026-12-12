import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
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

test('Kingdom games are the Home entry; Living World is an additional preview route',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const home=read('src/app/(tabs)/hub.tsx');
 assert.equal((home.match(/onKingdom=/g)||[]).length,2);
 assert.equal((home.match(/router\.push\('\/games'/g)||[]).length,2);
 assert.ok(read('src/features/season2/genesis/GenesisKingdomPortal.tsx').includes("router.push('/genesis-kingdom'"));
 const route=read('src/app/genesis-kingdom.tsx');
 assert.match(route,/if\(!isGenesisPreviewBuild\(\)\)return <Redirect/);
 assert.match(route,/kingdom-nature-panorama-compact\.webp/);
 assert.match(route,/buklod-community-village-stage1\.webp/);
 assert.match(route,/kingdom_map_footer/);
 // Approved local adventure is now embedded; server/reward isolation remains mandatory.
 assert.match(route,/<LivingKingdomAdventure/);
 assert.doesNotMatch(route,/supabase|awardPoints|redeemMyCharacterCollectible/);
 assert.match(route,/router\.navigate\('\/games'/);
 assert.match(read('src/app/games/_layout.tsx'),/isGenesisPreviewBuild\(\) && shouldBlockGenesisGameRoute\(pathname, stationIds\)/);
});
test('approved atlas direction and action selection uses actual clip ID rather than mirrored substitute',()=>{
 const actor={id:'hero',assetId:'idle-r',size:32,opacity:1,offsetMs:0,clip:{columns:1,rows:1,frames:1,fps:1},
  animations:{walk:{left:{assetId:'walk-l',clip:{columns:4,rows:2,frames:8,fps:8}},right:{assetId:'walk-r',clip:{columns:4,rows:2,frames:8,fps:8}}},idle:{right:{assetId:'idle-r',clip:{columns:4,rows:2,frames:8,fps:8}}}},
  path:[{x:.7,y:.5,ms:1000},{x:.3,y:.5,ms:1000}]};
 assert.equal(sampleActor(actor,500).assetId,'walk-l');
 assert.equal(sampleActor(actor,1500).assetId,'walk-r');
 assert.equal(sampleActor(actor,500).frame,4);
 assert.equal(sampleActor(actor,500).flip,false);
});

test('offline Kingdom music preserves explicit activation and priority; pinned real recordings',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url));
 const source=read('src/features/season2/genesis/GenesisKingdomSoundtrack.tsx').toString();
 for(const token of ['useState(false)','subscribeBuklodAudioFocus','subscribeBuklodPttVoiceActivity','isBuklodGameSoundEnabled','mixWithOthers','current?.remove()','setEnabled(false)']) assert.ok(source.includes(token),token);
 assert.doesNotMatch(source,/requestBuklodAudioFocus|setIsAudioActiveAsync|https?:|supabase/);
 assert.ok(read('src/app/genesis-kingdom.tsx').toString().includes('<GenesisKingdomSoundtrack key={realm} realm={realm}/>'));
 const manifest=JSON.parse(read('assets/sounds/kingdom-premium/manifest.json'));
 for(const name of ['kingdom-theme.ogg','kingdom-village.ogg']){
  const b=read('assets/sounds/kingdom-premium/'+name);
  assert.equal(b.subarray(0,4).toString(),'OggS');
  assert.equal(b.length,manifest[name].bytes);
  assert.equal(createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),manifest[name].sha);
 }
});

test('available Arena front-facing animated WebP clips preserve aspect and do not impersonate absent NPC roles',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const scenes=read('src/features/season2/genesis/genesisLivingWorldScenes.ts');
 const layer=read('src/features/season2/genesis/GenesisLivingWorldLayer.tsx');
 assert.match(scenes,/ARENA_VILLAGE_HEROES/);
 assert.match(scenes,/idle:\{left:idle,right:idle\},walk:\{left:walk,right:walk\}/);
 assert.match(scenes,/if\(role==='hero'\)/);
 assert.match(scenes,/if\(!group\?\.size\)return null/);
 assert.match(scenes,/const clip=\{columns:1,rows:1,frames:1,fps:1\}/);
 assert.match(layer,/isArenaAnimatedWebp\(sample.assetId\)\?<ExpoImage/);
 assert.match(layer,/contentFit="contain" autoplay transition=\{0\}/);
 assert.match(layer,/frameWidth\*clip.columns/);
 assert.match(layer,/left:-frameWidth\*sample.column/);
 const qa=read('scripts/local-genesis-206-cumulative-runtime-qa.sh');
 assert.match(qa,/living-world-available-assets/);
 assert.match(qa,/verify-genesis-arena-village-assets.mjs/);
});

test('animated WebP verifier rejects sheets and incorrect animation geometry or frame counts',async()=>{
 const {verifyArenaAnimatedWebp}=await import('../scripts/lib/verify-arena-animated-webp.mjs');
 const chunk=(name,data)=>{const h=Buffer.alloc(8);h.write(name);h.writeUInt32LE(data.length,4);return Buffer.concat([h,data,Buffer.alloc(data.length%2)]);};
 const build=(width=256,count=8,flags=2)=>{
  const canvas=Buffer.alloc(10);canvas[0]=flags;canvas.writeUIntLE(width-1,4,3);canvas.writeUIntLE(383,7,3);
  const frame=Buffer.alloc(18);frame.writeUIntLE(255,6,3);frame.writeUIntLE(383,9,3);frame.writeUIntLE(110,12,3);
  const body=Buffer.concat([Buffer.from('WEBP'),chunk('VP8X',canvas),chunk('ANIM',Buffer.alloc(6)),...Array.from({length:count},()=>chunk('ANMF',frame))]);
  const header=Buffer.alloc(8);header.write('RIFF');header.writeUInt32LE(body.length,4);return Buffer.concat([header,body]);
 };
 assert.deepEqual(verifyArenaAnimatedWebp(build()),{frames:8,totalMs:880});
 assert.throws(()=>verifyArenaAnimatedWebp(build(1024)),/canvas width/);
 assert.throws(()=>verifyArenaAnimatedWebp(build(256,7)),/frame count/);
 assert.throws(()=>verifyArenaAnimatedWebp(build(256,8,0)),/animation flag/);
 assert.throws(()=>verifyArenaAnimatedWebp(build().subarray(0,-1)),/RIFF size/);
});
