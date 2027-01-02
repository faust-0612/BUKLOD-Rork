import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createWallOutboxStage} from '../src/lib/buklodWallOutboxStage.ts';
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',X='11111111-1111-4111-8111-111111111111';
test('saved job exclusive lease and explicit uncertain acknowledgement',async()=>{
 const m=new Map();
 const outbox=createWallOutboxStage({read:async k=>m.get(k)??null,write:async(k,v)=>{m.set(k,v)},remove:async k=>{m.delete(k)}},{stat:async()=>null,mkdir:async()=>{},copy:async()=>{},removeTree:async()=>{}},'file:///private/');
 await outbox.stage(A,X,{body:'test',category:'reflection',mentionIds:[]},[]);
 await outbox.acquire(A,X);
 await assert.rejects(outbox.acquire(A,X),/already active/);
 await assert.rejects(outbox.discardIdle(A,X),/active/);
 await outbox.markUncertain(A,X);
 await assert.rejects(outbox.acknowledgeUncertain(A,X),/active/);
 outbox.release(A,X);
 await assert.rejects(outbox.discardIdle(A,X),/Resolve server status/);
 await outbox.acknowledgeUncertain(A,X);
 assert.equal(await outbox.inspect(A),null);
});
test('eligible native draft staged before composer clears and uncertain state before write',()=>{
 const wall=readFileSync(new URL('../src/app/(tabs)/buklod.tsx',import.meta.url),'utf8');
 const p=wall.slice(wall.indexOf('const publish=async('),wall.indexOf('/* BUKLOD_COMMUNITY_AUTHOR_FOLLOW_ALL_R2 */'));
 // The offline enqueue returns before the separate native upload path.
 const offline=p.indexOf('if(!communityOnlineRef.current&&!recovering)');
 const native=p.indexOf('const outbox=getNativeWallOutbox()');
 const queued=p.indexOf('await queueWallAction(submitOwner');
 const clear=p.indexOf("setBody('')");
 assert.ok(offline>=0&&offline<queued&&queued<clear&&clear<native);
 assert.match(p.slice(queued,clear),/commentAccountIdRef.current===submitOwner && wallDraftRevisionRef.current===submittedDraftRevision/);
 const staged=p.indexOf('await outbox.stage(');
 assert.ok(native<staged&&staged<p.indexOf("setBody('')",native));
 assert.ok(p.indexOf('await getNativeWallOutbox().markUncertain')<p.indexOf('await createPost(uploaded[0]??null)'));
 assert.match(p,/snapshot.audience==='public'&&\(!snapshot.wallVideo\|\|/);
 assert.match(p,/snapshot.wallVideo.durationSeconds<=BUKLOD_WALL_VIDEO_MAX_DURATION_SECONDS/);
 assert.match(p,/await assertCommunityVideoQuotaAvailable\(snapshot.wallVideo.sizeBytes\)/);
 assert.match(p,/existing.phase!=='ready'/);
 assert.match(p,/post-\$\{stagedOperationId\}-\$\{uploadAttemptId\}-\$\{index\}/);
 assert.match(wall,/RETRY SAVED PUBLIC POST/);
 assert.match(wall,/Alert.alert\('Retry saved public post'/);
});

test('explicit retry never assumes a prior non-overwriting storage object is complete',()=>{
 const wall=readFileSync(new URL('../src/app/(tabs)/buklod.tsx',import.meta.url),'utf8');
 assert.match(wall,/const uploadAttemptId=stagedOperationId\?WallOutboxCrypto.randomUUID\(\):null/);
 assert.match(wall,/createdPostId&&checkpointId&&!checkpointClearFailed/);
});

test('staging cannot clear a newer draft or retry a saved job after account switch',()=>{
 const wall=readFileSync(new URL('../src/app/(tabs)/buklod.tsx',import.meta.url),'utf8');
 const p=wall.slice(wall.indexOf('const publish=async()=>'),wall.indexOf('/* BUKLOD_COMMUNITY_AUTHOR_FOLLOW_ALL_R2 */'));
 assert.match(p,/const submittedDraftRevision=wallDraftRevision;/);
 assert.ok(p.indexOf('wallDraftRevisionRef.current!==submittedDraftRevision')<p.indexOf("setBody('')"));
 assert.match(wall,/if\(commentAccountIdRef.current===job.owner\)void publishSavedWallDraft\(job.operationId\)/);
 assert.ok(p.indexOf('finalPublishAuth.session?.user.id!==snapshot.userId')<p.indexOf('await createPost(uploaded[0]??null)'));
});

test('saved video restoration preserves measured duration, size and non-overwriting upload attempt',()=>{
 const wall=readFileSync(new URL('../src/app/(tabs)/buklod.tsx',import.meta.url),'utf8');
 assert.match(wall,/videoDurationSeconds:snapshot.wallVideo.durationSeconds/);
 assert.match(wall,/durationSeconds=recovered.draft.videoDurationSeconds/);
 assert.match(wall,/snapshot.wallVideo=\{uri:savedVideo.uri,mimeType:savedVideo.mimeType,sizeBytes:savedVideo.sizeBytes,durationSeconds\}/);
 assert.match(wall,/post-video-\$\{stagedOperationId\}-\$\{uploadAttemptId\}/);
});

test('saved public retry rejects stale confirmation and never inherits another audience',()=>{
 const wall=readFileSync(new URL('../src/app/(tabs)/buklod.tsx',import.meta.url),'utf8');
 const start=wall.indexOf('const publishSavedWallDraft=async');
 const native=wall.indexOf('const outbox=getNativeWallOutbox()',start);
 const clear=wall.indexOf("setBody('')",native);
 assert.ok(start>=0&&native>start&&clear>native);
 const p=wall.slice(start,clear);
 assert.ok(p.indexOf('wallDraftRevisionRef.current!==submittedDraftRevision')<p.indexOf('readWallPublishCheckpoint'));
 assert.match(p,/recovering&&audience!=='public'/);
 const restore=p.slice(p.indexOf('const recovered=await outbox.restore'),p.indexOf('}else if(recovering)'));
 for(const marker of ["snapshot.audience='public'","snapshot.groupId=null","snapshot.mentions=[]","snapshot.wallStyle=DEFAULT_WALL_POST_STYLE","snapshot.musicTrack=null","snapshot.motionPreset='none'"])assert.ok(restore.includes(marker),marker);
 assert.match(wall,/wallDraftRevision=useMemo\(\(\)=>\(\{\}\),\[user\?\.id,audience,group\?\.id,profile\?\.church_id/);
 assert.ok(p.indexOf("snapshot.audience!=='public'||body.trim()")<p.indexOf('await outbox.acquire'));
});
