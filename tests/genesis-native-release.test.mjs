import {test} from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {attempts,cohort,verify} from '../tools/genesis-native/verify.mjs';
import config from '../app.config.js';
const now=Date.now(),app='org.mzbministry.buklod',id=crypto.randomUUID(),cert='a'.repeat(43);
const record={salt:crypto.randomUUID(),sentAt:now,sequence:1,installation:crypto.randomUUID(),
 events:[{sequence:1,at:now-100,kind:'start',attempt:id,build:33,value:''}]};
function data(body){
 return {requestDetails:{requestPackageName:app,timestampMillis:now,nonce:crypto.createHash('sha256').update(body).digest('base64url')},
   appIntegrity:{packageName:app,appRecognitionVerdict:'PLAY_RECOGNIZED',versionCode:'33',certificateSha256Digest:[cert]},
   deviceIntegrity:{deviceRecognitionVerdict:['MEETS_DEVICE_INTEGRITY']},accountDetails:{appLicensingVerdict:'LICENSED'}};
}
test('native receipt requires matching Play identity, nonce, build, freshness and coverage',async()=>{
 const body=JSON.stringify(record),p=data(body);
 const ok=await verify(body,p,cert,now);
 assert(!JSON.stringify(ok).includes(id));
 await assert.rejects(verify(body+' ',p,cert,now));
 await assert.rejects(verify(body,p,'b'.repeat(43),now));
 await assert.rejects(verify(body,p,cert,now+150000));
 for(const delta of [{versionCode:32},{packageName:'other'},{appRecognitionVerdict:'UNRECOGNIZED_VERSION'}])
  await assert.rejects(verify(body,{...p,appIntegrity:{...p.appIntegrity,...delta}},cert,now));
 for(const delta of [{lostEvents:true},{sequence:3}]){
  const bad=JSON.stringify({...record,...delta});
  await assert.rejects(verify(bad,data(bad),cert,now));
 }
});
test('incomplete startup is unknown until OS crash evidence arrives',()=>{
 const events=[{sequence:1,kind:'start',attempt:'a'},{sequence:2,kind:'selected',attempt:'a',value:'new'}];
 assert.equal(attempts(events)[0].outcome,'unknown');
 events.push({sequence:3,kind:'start',attempt:'b'},{sequence:4,kind:'previousCrash',attempt:'b',value:'a'});
 assert.equal(attempts(events)[0].outcome,'early-crash');
 assert.throws(()=>attempts(events.slice(1)));
});
test('no manifest is never interpreted as a baseline assignment',()=>{
 const branches=new Map([['old','baseline']]),ids=new Map([['new','candidate']]);
 const events=[{kind:'noManifest'}];
 assert.throws(()=>cohort(events,branches,ids));
 events.push({kind:'offer',value:'new'});
 assert.equal(cohort(events,branches,ids),'candidate');
 events.push({kind:'route',value:'old'});
 assert.throws(()=>cohort(events,branches,ids));
});
test('observer has a dedicated runtime and cannot silently change the build 32 target',()=>{
 const saved={...process.env};
 try{
   Object.assign(process.env,{APP_VARIANT:'production',EXPO_PUBLIC_APP_ENV:'production',BUKLOD_APP_TARGET:'main'});
   for(const name of ['BUKLOD_GENESIS_PRODUCTION_RC','BUKLOD_SOS_NATIVE_R3','BUKLOD_ARENA_GODOT_ENABLED',
     'BUKLOD_GENESIS_GODOT_WORLDS','BUKLOD_ARENA_LIBRARY_BUNDLE','BUKLOD_GENESIS_GODOT_V205','BUKLOD_GENESIS_GODOT_V206'])
      process.env['EXPO_PUBLIC_'+name]='true';
   process.env.EXPO_PUBLIC_BUKLOD_ARENA_RANKED_ENABLED='false';
   process.env.EXPO_PUBLIC_BUKLOD_ARENA_EXPERIMENTAL='false';
   delete process.env.GENESIS_NATIVE_OBSERVER;
   const original=config({config:{}});
   assert.equal(original.android.versionCode,32);
   assert.equal(original.runtimeVersion,'2.0.6-genesis-production-rc');
   process.env.GENESIS_NATIVE_OBSERVER='1';
   const corrected=config({config:{}});
   assert.equal(corrected.android.versionCode,33);
   assert.notEqual(corrected.runtimeVersion,original.runtimeVersion);
   assert(corrected.plugins.includes('./tools/genesis-native/plugin.cjs'));
   process.env.BUKLOD_APP_TARGET='classroom';
   assert.throws(()=>config({config:{}}));
 }finally{process.env=saved;}
});
test('build 33 inherits the locked Android flags with local versioning and no auto-increment',async()=>{
 const {readFileSync}=await import('node:fs');
 const eas=JSON.parse(readFileSync('eas.json','utf8'));
 const observer=eas.build['genesis-observer-33'];
 assert.equal(eas.cli.appVersionSource,'local');
 assert.equal(observer.autoIncrement,false);
 assert.equal(observer.env.GENESIS_NATIVE_OBSERVER,'1');
 assert.equal(observer.extends,'season2-genesis-production-aab');
 assert.equal(eas.build[observer.extends].env.GENESIS_NATIVE_OBSERVER,undefined);
});
