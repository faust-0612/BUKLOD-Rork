import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const moduleOf=async source=>import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(source)));
const policy=await moduleOf(read('src/lib/leanMediaPolicy.ts'));
const {signKlMedia}=await moduleOf(read('src/lib/kabihasnang-ligaw/signKlMedia.ts'));

test('portrait, landscape and small images never upscale; soft limits are purposeful',()=>{
 assert.deepEqual(policy.fitLeanImage(4000,3000,1440),{width:1440,height:1080});
 assert.deepEqual(policy.fitLeanImage(900,1800,1440),{width:720,height:1440});
 assert.equal(policy.fitLeanImage(200,100,512),null);
 assert.equal(policy.fitLeanImage(undefined,100,512),null);
 assert.equal(policy.base64Bytes('YQ=='),1);
 assert.equal(policy.base64Bytes('YWI='),2);
 assert.equal(policy.base64Bytes('YWJj'),3);
 assert.equal(policy.LEAN_IMAGE_POLICY.avatar.maxEdge,512);
});

test('local still compression is bounded, PNG retains alpha format, and no paid transform is invoked',async()=>{
 const calls=[];
 globalThis.__leanMock={SaveFormat:{JPEG:'jpeg',PNG:'png'},manipulateAsync:async(uri,actions,options)=>{
  calls.push({uri,actions,options});
  const dimensions=actions[0]?.resize??{width:3000,height:2000};
  return {uri:'file:///resized-'+calls.length,...dimensions,base64:calls.length===1?'YQ=='.repeat(20):'YQ=='};
 }};
 try {
  const original=read('src/lib/prepareLeanStillImage.ts')
   .replace("import * as ImageManipulator from 'expo-image-manipulator';","const ImageManipulator=globalThis.__leanMock;")
   .replace("import { base64Bytes, fitLeanImage } from './leanMediaPolicy';",read('src/lib/leanMediaPolicy.ts'));
  const {prepareLeanStillImage}=await moduleOf(original);
  const out=await prepareLeanStillImage({uri:'file:///source.png',width:3000,height:2000,mimeType:'image/png'},{maxEdge:1440,targetBytes:10,jpegQuality:.74});
  assert.equal(calls.length,2);
  assert.equal(out.contentType,'image/png');
  assert.equal(out.size,1);
  assert.deepEqual(calls[0].actions[0].resize,{width:1440,height:960});
  assert.equal(calls[0].options.format,'png');
 } finally {delete globalThis.__leanMock;}
});

test('chapter signing is one request for unique paths; denial stays denied',async()=>{
 const items=[{kind:'cover',placement:0,path:'a'},{kind:'illustration',placement:1,path:'b'},{kind:'illustration',placement:2,path:'a'}];
 let many=0,one=0;
 const result=await signKlMedia(items,{
  createSignedUrls:async(paths,seconds)=>{many++;assert.deepEqual(paths,['a','b']);assert.equal(seconds,3600);return {data:[{path:'a',signedUrl:'signed-a'},{path:'b',error:'denied'}],error:null};},
  createSignedUrl:async()=>{one++;throw Error('Unexpected fallback');},
 });
 assert.equal(many,1);assert.equal(one,0);
 assert.equal(result[0].url,'signed-a');assert.equal(result[1].error,'denied');assert.equal(result[2].url,'signed-a');
});
test('batch endpoint failure retains private single-path fallback',async()=>{
 let fallback=0;
 const result=await signKlMedia([{kind:'music',placement:0,path:'track'}],{
  createSignedUrls:async()=>({data:null,error:{message:'temporary'}}),
  createSignedUrl:async(path,seconds)=>{fallback++;assert.equal(path,'track');assert.equal(seconds,3600);return {data:{signedUrl:'private-url'},error:null};},
 });
 assert.equal(fallback,1);assert.equal(result[0].url,'private-url');
});

test('quick-note requests batch within one viewer and preserve deduplication',async()=>{
 const source=read('src/components/ProfileAvatar.tsx');let calls=0,viewer='viewer-a';
 globalThis.__noteMock={auth:{getSession:async()=>({data:{session:{user:{id:viewer}}}})},from:()=>({select:()=>({in:async(_col,ids)=>{calls++;return {data:ids.map(user_id=>({user_id,quick_note:user_id})),error:null};}})})};
 try{
  const body=source.slice(source.indexOf('const STATUS_NOTE_TTL_MS'),source.indexOf('type ProfileAvatarProps'));
  const {readQuickNote}=await moduleOf('const supabase=globalThis.__noteMock; const repairMojibakeText=(s)=>s;\n'+body+'\nexport {readQuickNote};');
  assert.deepEqual(await Promise.all([readQuickNote('viewer-a','one'),readQuickNote('viewer-a','two'),readQuickNote('viewer-a','one')]),['one','two','one']);
  assert.equal(calls,1);
  const stale=readQuickNote('viewer-a','new');viewer='viewer-b';
  assert.equal(await stale,'');assert.equal(calls,1);
 }finally{delete globalThis.__noteMock;}
});
test('foreground catch-up preserves read sync; animation, proof and existing documents are not transcoded',()=>{
 const unread=read('src/hooks/useBuklodConnectUnread.ts');
 assert.match(unread,/if \(foreground\) void refresh\(\)/);
 assert.match(unread,/foreground && !wasForeground/);
 assert.match(unread,/subscribeConnectRead\(/);
 assert.match(unread,/scheduleRealtimeRefresh/);
 assert.match(read('src/hooks/useBuklodOfflineCache.ts'),/if \(!foreground\) \{ skipped = true; return; \}/);
 assert.match(read('src/lib/buklodConnect.ts'),/mime === 'image\/gif'/);
 assert.match(read('src/app/advertise/index.tsx'),/c==='photo' && bucket==='paid-ad-media'/);
 assert.match(read('src/components/kabihasnang-ligaw/KlAdminMediaUpload.tsx'),/type: 'audio\/\*'/);
 assert.match(read('supabase/migrations/20261228120224_buklod_greeting_dispatch_idle_fast_path_20261228.sql'),/exit when not exists/);
});
