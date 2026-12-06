import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createWallPublishCheckpoint} from '../src/lib/buklodWallPublishFence.ts';
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',X='11111111-1111-4111-8111-111111111111',Y='22222222-2222-4222-8222-222222222222';
const fixture=()=>{const data=new Map();return {data,storage:{read:async k=>data.get(k)??null,write:async(k,v)=>{data.set(k,v)},remove:async k=>{data.delete(k)}}}};
test('restart retains pending marker, account isolation and exact operation clear',async()=>{
 const {data,storage}=fixture();const a=createWallPublishCheckpoint(storage);
 await a.begin(A,X);
 const restored=createWallPublishCheckpoint(storage);
 assert.equal((await restored.read(A)).operationId,X);
 assert.equal(await restored.read(B),null);
 await assert.rejects(restored.begin(A,Y),/earlier post/);
 assert.equal(await restored.clear(A,Y),false);
 assert.deepEqual(Object.keys(JSON.parse([...data.values()][0])).sort(),['operationId','startedAt','version']);
 assert.equal(await restored.clear(A,X),true);
 assert.equal(await restored.read(A),null);
});
test('same-owner concurrent begin never overwrites marker; other owner independent',async()=>{
 const {storage}=fixture();const p=createWallPublishCheckpoint(storage);
 const result=await Promise.allSettled([p.begin(A,X),p.begin(A,Y),p.begin(B,Y)]);
 assert.deepEqual(result.map(r=>r.status),['fulfilled','rejected','fulfilled']);
 assert.equal((await p.read(A)).operationId,X);
 assert.equal((await p.read(B)).operationId,Y);
});
test('read/write failures fail closed; no automatic expiry or replay',async()=>{
 const {data,storage}=fixture();const p=createWallPublishCheckpoint(storage);
 await p.begin(A,X);const key=[...data.keys()][0];data.set(key,'bad-json');
 await assert.rejects(p.read(A),/unreadable/);
 await assert.rejects(p.begin(A,Y),/unreadable/);
 assert.equal(data.get(key),'bad-json');
 const bad=createWallPublishCheckpoint({...storage,write:async()=>{throw Error('storage unavailable')}});
 await assert.rejects(bad.begin(B,Y),/storage unavailable/);
});
test('MAIN composer checks persisted marker before clearing draft and before legacy canonical create',()=>{
 const wall=readFileSync(new URL('../src/app/(tabs)/buklod.tsx',import.meta.url),'utf8');
 const start=wall.indexOf('const publish=async()=>'),end=wall.indexOf('/* BUKLOD_COMMUNITY_AUTHOR_FOLLOW_ALL_R2 */',start);
 assert.ok(start>=0&&end>start);const p=wall.slice(start,end);
 assert.ok(p.indexOf('await readWallPublishCheckpoint(submitOwner)')<p.indexOf("setBody('')"));
 assert.ok(p.indexOf('await beginWallPublishCheckpoint(snapshot.userId)')<p.indexOf('await createPost(uploaded[0]??null)'));
 assert.ok(p.indexOf('await attachCommunityPostMedia(')<p.indexOf('await clearWallPublishCheckpoint(snapshot.userId,checkpointId)'));
 assert.match(p,/I checked the feed/);
 assert.doesNotMatch(p,/discardIncompleteCommunityPost|buklod_publish_wall_once_v1/);
});

test('manual acknowledgement cannot clear an in-flight write, but can clear a finished uncertain operation',async()=>{
 const {storage}=fixture();const p=createWallPublishCheckpoint(storage);
 await p.begin(A,X);
 await assert.rejects(p.acknowledge(A,X),/still in progress/);
 p.finish(A,Y);
 await assert.rejects(p.acknowledge(A,X),/still in progress/);
 p.finish(A,X);
 assert.equal(await p.acknowledge(A,Y),false);
 assert.equal(await p.acknowledge(A,X),true);
});
