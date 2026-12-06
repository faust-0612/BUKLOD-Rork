import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';
const src=readFileSync('src/lib/communityWallPageSession.ts','utf8');
const {createWallPageSession,beginWallPage,commitWallPage,finishWallPage}=vm.runInNewContext(stripTypeScriptTypes(src).replace(/^export\s+/gm,'')+'\n({createWallPageSession,beginWallPage,commitWallPage,finishWallPage})');
test('v8 offsets count revoked rows and session remains stable',()=>{
 const s=createWallPageSession(),p=beginWallPage(s,'a',false);
 assert.equal(commitWallPage(s,p,7,8,{sessionId:'s',nextOffset:11,hasMore:true}),true);
 finishWallPage(s,p);
 const q=beginWallPage(s,'a',true);assert.equal(q.offset,11);assert.equal(s.fairSession,'s');
 assert.equal(commitWallPage(s,q,0,8,{sessionId:'s',nextOffset:25,hasMore:false}),true);
 finishWallPage(s,q);assert.equal(beginWallPage(s,'a',true),null);
});
test('failed rotation keeps previous session; account switch clears it',()=>{
 const s=createWallPageSession(),p=beginWallPage(s,'a',false);
 commitWallPage(s,p,8,8,{sessionId:'old',nextOffset:8,hasMore:true});finishWallPage(s,p);
 const refresh=beginWallPage(s,'a',false);finishWallPage(s,refresh);assert.equal(s.fairSession,'old');
 const next=beginWallPage(s,'b',false);assert.equal(s.fairSession,undefined);
 assert.equal(commitWallPage(s,refresh,8,8,{sessionId:'bad',nextOffset:8,hasMore:true}),false);
 assert.equal(commitWallPage(s,next,8,8,{sessionId:'new',nextOffset:0,hasMore:true}),false);
});
test('only explicit refresh rotates v8 and fallback is limited to missing RPC',()=>{
 const wall=readFileSync('src/app/(tabs)/buklod.tsx','utf8');
 assert.match(wall,/rotate: true/);assert.match(wall,/p_rotate:!appendPage186L && Boolean\(options\?\.rotate\)/);
 assert.match(wall,/\['PGRST202','42883'\]/);assert.match(wall,/!session.fairSession && !appendPage186L/);
 assert.match(wall,/page.session_id === session.fairSession/);
});
