import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createWallOutboxStage,WALL_OUTBOX_MAX_TOTAL_BYTES,WALL_OUTBOX_MAX_VIDEO_BYTES,WALL_OUTBOX_STALE_MS} from '../src/lib/buklodWallOutboxStage.ts';
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',X='11111111-1111-4111-8111-111111111111',Y='22222222-2222-4222-8222-222222222222';
const root='file:///private/documents/outbox/',uri='content://gallery/123',draft={body:'draft',category:'reflection',mentionIds:[B]},media=[{uri,mimeType:'image/jpeg'}];
function fixture(){
 const records=new Map(),sizes=new Map([[uri,123]]),events=[];
 const storage={read:async k=>records.get(k)??null,write:async(k,v)=>{events.push('write:'+JSON.parse(v).phase);records.set(k,v)},remove:async k=>{records.delete(k)}};
 const files={stat:async p=>sizes.get(p)??null,mkdir:async()=>{},copy:async(a,b)=>{events.push('copy');sizes.set(b,sizes.get(a))},removeTree:async p=>{events.push('remove');for(const k of sizes.keys())if(k.startsWith(p))sizes.delete(k)}};
 return {records,sizes,events,storage,files,open:(now=()=>1000)=>createWallOutboxStage(storage,files,root,now)};
}
test('journal precedes copy, restart restores only owned private staged bytes',async()=>{
 const f=fixture(),p=f.open();await p.stage(A,X,draft,media);
 assert.deepEqual(f.events,['write:preparing','copy','write:ready']);
 const raw=[...f.records.values()][0];assert.ok(!raw.includes(uri));assert.ok(!raw.includes(root));
 const q=f.open();assert.equal(await q.inspect(B),null);
 const restored=await q.restore(A,X);
 assert.equal(restored.assets[0].uri,root+A+'/'+X+'/0.jpg');
 assert.equal(restored.assets[0].sizeBytes,123);
 assert.deepEqual(restored.draft,draft);
 await assert.rejects(q.restore(B,X),/operation changed/);
 await assert.rejects(q.stage(A,Y,draft,media),/earlier saved upload/);
});
test('uncertain writes survive restart, never restore or discard until confirmed',async()=>{
 const f=fixture(),p=f.open();await p.stage(A,X,draft,media);await p.markUncertain(A,X);
 const q=f.open(()=>WALL_OUTBOX_STALE_MS+2000);
 assert.equal((await q.inspect(A)).stale,true);
 await assert.rejects(q.restore(A,X),/pre-submit/);
 await assert.rejects(q.discard(A,X),/Resolve server status/);
 await assert.rejects(q.markConfirmed(A,Y),/operation changed/);
 await q.markConfirmed(A,X);await q.discard(A,X);
 assert.equal(await q.inspect(A),null);assert.equal(f.sizes.get(uri),123);
});
test('same-owner staging serialized and account folders isolated',async()=>{
 const f=fixture(),p=f.open();const settled=await Promise.allSettled([p.stage(A,X,draft,media),p.stage(A,Y,draft,media),p.stage(B,Y,draft,media)]);
 assert.deepEqual(settled.map(x=>x.status),['fulfilled','rejected','fulfilled']);
 await p.discard(A,X);assert.equal((await p.inspect(B)).operationId,Y);
 assert.equal((await p.restore(B,Y)).assets[0].uri,root+B+'/'+Y+'/0.jpg');
});
test('limits, untrusted paths, GIF retirement and unknown sizes fail before copying',async()=>{
 const f=fixture(),p=f.open();assert.throws(()=>p.stage('../x',X,draft,media),/account/);
 await assert.rejects(p.stage(A,'../x',draft,media),/identity/);
 await assert.rejects(p.stage(A,X,draft,[{uri:'https://example.org/photo.jpg',mimeType:'image/jpeg'}]),/local media/);
 await assert.rejects(p.stage(A,X,draft,[{uri,mimeType:'image/gif'}]),/local media/);
 await assert.rejects(p.stage(A,X,draft,[{uri:'file:///missing',mimeType:'image/jpeg'}]),/size/);
 f.sizes.set(uri,WALL_OUTBOX_MAX_VIDEO_BYTES+1);
 await assert.rejects(p.stage(A,X,draft,[{uri,mimeType:'video/mp4'}]),/limit/);
 f.sizes.set(uri,WALL_OUTBOX_MAX_TOTAL_BYTES);
 await assert.rejects(p.stage(A,X,draft,[...media,...media]),/limit/);
 assert.deepEqual(f.events,[]);
});
test('partial copies fail closed, corrupt journal cannot be overwritten, missing bytes block restore',async()=>{
 const f=fixture();const p=createWallOutboxStage(f.storage,{...f.files,copy:async(a,b)=>{f.sizes.set(b,1);throw Error('disk full')},removeTree:async()=>{throw Error('cleanup failed')}},root,()=>1000);
 await assert.rejects(p.stage(A,X,draft,media),/Keep the original draft/);
 assert.equal((await f.open().inspect(A)).phase,'preparing');
 await assert.rejects(f.open().restore(A,X),/pre-submit/);
 await f.open().discard(A,X);
 const q=f.open();await q.stage(A,X,draft,media);f.sizes.delete(root+A+'/'+X+'/0.jpg');
 await assert.rejects(q.restore(A,X),/missing/);
 await assert.rejects(q.markUncertain(A,X),/missing/);
 const key=[...f.records.keys()][0];f.records.set(key,'bad');
 await assert.rejects(q.stage(A,Y,draft,media),/unreadable/);
 assert.equal(f.records.get(key),'bad');
});

test('basic video and photos recover exact duration and staged bytes after restart; invalid metadata rejected',async()=>{
 const f=fixture(),p=f.open(),video='file:///video.mp4';f.sizes.set(video,4096);
 const inputs=[...media,{uri:video,mimeType:'video/mp4'}];
 await assert.rejects(p.stage(A,X,draft,inputs),/metadata is incomplete/);
 await assert.rejects(p.stage(A,X,{...draft,videoDurationSeconds:1801},inputs),/duration/);
 await assert.rejects(p.stage(A,X,{...draft,videoDurationSeconds:30},media),/metadata is incomplete/);
 await p.stage(A,X,{...draft,videoDurationSeconds:30},inputs);
 const restored=await f.open().restore(A,X);
 assert.equal(restored.draft.videoDurationSeconds,30);
 assert.equal(restored.assets[1].uri,root+A+'/'+X+'/1.mp4');
 assert.equal(restored.assets[1].sizeBytes,4096);
 await p.markUncertain(A,X);await assert.rejects(f.open().restore(A,X),/pre-submit/);
});
