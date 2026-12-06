import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validConnectMediaManifest,connectMediaObjectPath,sameConnectMediaBytes,CONNECT_MEDIA_FILE_LIMIT} from '../src/lib/connectMediaManifest.mjs';
const c={userId:'11111111-1111-4111-8111-111111111111',containerId:'22222222-2222-4222-8222-222222222222',mode:'direct'};
const id='local-33333333-3333-4333-8333-333333333333';
const f={name:'photo.jpg',mimeType:'image/jpeg',size:12};
test('stable account/room/message/index path; no traversal',()=>{
 const p=connectMediaObjectPath(c,id,0,f);
 assert.equal(p,connectMediaObjectPath(c,id,0,f));assert.notEqual(p,connectMediaObjectPath(c,id,1,f));
 assert.throws(()=>connectMediaObjectPath({...c,userId:'../x'},id,0,f));
 assert.throws(()=>connectMediaObjectPath(c,id,0,{...f,name:'../bad.jpg'}));
 assert.throws(()=>connectMediaObjectPath(c,id,12,f));
});
test('limits, album constraints and invalid manifests',()=>{
 assert.equal(validConnectMediaManifest([f]),true);assert.equal(validConnectMediaManifest([{...f,size:0}]),false);
 assert.equal(validConnectMediaManifest([{...f,size:CONNECT_MEDIA_FILE_LIMIT+1}]),false);
 assert.equal(validConnectMediaManifest(Array(12).fill({...f,size:CONNECT_MEDIA_FILE_LIMIT})),false);
 assert.equal(validConnectMediaManifest([f,{...f,mimeType:'video/mp4'}]),false);
 assert.equal(validConnectMediaManifest([{...f,mimeType:'audio/mp4'}]),true);
});
test('ambiguous upload requires exact bytes, not just same size',()=>{
 assert.equal(sameConnectMediaBytes(Uint8Array.of(1,2),Uint8Array.of(1,2)),true);
 assert.equal(sameConnectMediaBytes(Uint8Array.of(1,2),Uint8Array.of(1,3)),false);
 assert.equal(sameConnectMediaBytes(Uint8Array.of(1),Uint8Array.of(1,0)),false);
});
test('media stage, replay, delete and failed retry share persistent outbox',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const media=read('src/lib/connectQueuedMedia.ts'), thread=read('src/components/BuklodConnectThread.tsx'), root=read('src/components/connect/ConnectStandaloneOutboxRecovery.tsx');
 assert.match(media,/source.copy\(dest\)/);assert.match(media,/await storeConnectTextOutbox\(c,durable\)/);
 assert.match(media,/upsert:false/);assert.match(media,/sameConnectMediaBytes/);assert.match(media,/await removeConnectTextOutbox\(c,id\)/);
 assert.match(thread,/stageConnectMedia\(context,row,picks,isCurrent\)/);assert.match(thread,/sendConnectQueuedMessage\(context, latest/);
 assert.match(root,/sendConnectQueuedMessage\(context,row,shouldContinue\)/);assert.match(thread,/removeConnectQueuedMessage\(outboxContext, id\)/);
});
