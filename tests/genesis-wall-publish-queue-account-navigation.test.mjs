import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createCommunityPublishQueue} from '../src/lib/buklodCommunityPublishQueue.ts';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('owner-scoped notices never reach another account or signed-out viewer',async()=>{
 const timers=[];const q=createCommunityPublishQueue(fn=>timers.push(fn));
 const b=[],guest=[];
 q.subscribe('b',rows=>b.push(rows));q.subscribe('',rows=>guest.push(rows));
 let finish;
 q.enqueue('a','Uploading',async notice=>{notice('Uploading 1/2');await new Promise(resolve=>{finish=resolve});});
 assert.equal(q.getNotice('a'),'Uploading 1/2');assert.equal(q.getNotice('b'),null);assert.equal(q.getNotice(''),null);
 finish();await tick();assert.equal(q.getNotice('a'),'Posted.');
 assert.ok(b.every(rows=>rows.length===0));assert.ok(guest.every(rows=>rows.length===0));
 timers.forEach(fn=>fn());assert.equal(q.getNotice('a'),null);
});
test('raw provider errors stay private and faulty subscribers cannot interrupt work',async()=>{
 const q=createCommunityPublishQueue(()=>{});
 q.subscribe('a',()=>{throw Error('bad UI')});
 q.enqueue('a','Uploading',async()=>{throw Error('private file://secret?token=private')});
 await tick();assert.equal(q.getNotice('a'),'Posting needs attention. Check your Community feed.');
});
test('banner remounts per owner and session checked before media and follow-up writes',()=>{
 const banner=readFileSync(new URL('../src/components/BuklodPublishBanner.tsx',import.meta.url),'utf8');
 const wall=readFileSync(new URL('../src/app/(tabs)/buklod.tsx',import.meta.url),'utf8');
 assert.match(banner,/OwnedPublishBanner key=\{ownerId\}/);
 assert.match(banner,/subscribeCommunityPublishQueue\(ownerId,jobs/);
 assert.match(wall,/enqueueCommunityPublish\(\s*snapshot.userId,/);
 assert.match(wall,/async\(photo,index\)=>\{\s*await assertLivePublishOwner/);
 assert.match(wall,/if\(uploaded.length && createdPostId\)\{\s*await assertLivePublishOwner/);
 assert.match(wall,/await assertLivePublishOwner\(\);\s*await saveBuklodPostCreative/);
});
