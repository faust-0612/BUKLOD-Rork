import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {connectOutboxFailure,connectOutboxRetryDelay} from '../src/lib/connectOutboxRetry.mjs';
import {connectCachedPhotoKey} from '../src/lib/connectCachedPhoto.mjs';
import {drainConnectAccountOutbox} from '../src/lib/connectAccountOutboxDrain.mjs';
test('transient retry is bounded and immutable identity is preserved',()=>{
 let row={id:'id',body:'hello',media:[{name:'x'}],state:'queued'};
 for(const [i,delay] of [5000,15000,45000,120000].entries()){row=connectOutboxFailure(row,{status:503},1000);assert.equal(row.state,'queued');assert.equal(row.attempts,i+1);assert.equal(connectOutboxRetryDelay(row,1000),delay);assert.equal(row.id,'id');assert.equal(row.media[0].name,'x');}
 assert.equal(connectOutboxFailure(row,{status:503},1000).state,'failed');
 assert.equal(connectOutboxFailure({state:'queued'},{status:403},1000).state,'failed');
});
test('deferred rows never send before deadline',async()=>{
 let sends=0;const delays=[];const row={id:'id',state:'queued',retry_at:Date.now()+60000};
 const more=await drainConnectAccountOutbox({shouldContinue:()=>true,list:async()=>[{context:{},row}],isFocused:()=>false,onDeferred:d=>delays.push(d),send:async()=>{sends++;}});
 assert.equal(more,false);assert.equal(sends,0);assert.ok(delays[0]>0);
});
test('photo cache key never aliases accounts or rooms',()=>{
 const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222',room='33333333-3333-4333-8333-333333333333';
 const p='direct/'+room+'/'+a+'/photo.jpg';
 assert.ok(connectCachedPhotoKey(a,'direct',room,p));
 assert.notEqual(connectCachedPhotoKey(a,'direct',room,p),connectCachedPhotoKey(b,'direct',room,p));
 assert.equal(connectCachedPhotoKey(a,'scope',room,p),null);assert.equal(connectCachedPhotoKey(a,'direct',room,p+'/../secret'),null);
});
test('photo cache and offline search wiring',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 assert.match(read('src/components/BuklodConnectThread.tsx'),/ExpoImage.getCachePathAsync\(key\)/);
 assert.match(read('src/components/connect/ConnectMessageBubble.tsx'),/cacheKey: slots\[0\].cacheKey/);
 assert.match(read('src/components/connect/ConnectThreadLibrary.tsx'),/hasOlder&&!offline/);
});
