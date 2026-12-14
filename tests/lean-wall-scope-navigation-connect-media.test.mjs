import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';
import {checkWallDraft, encodeWallPhoto} from '../src/lib/communityWallLean.ts';
import {communityFirstPageLimit,communityPhotoPrefetchBudget} from '../src/lib/buklodNetworkQuality.ts';
import {SCALE_LIMITS} from '../src/lib/performanceScale.ts';

test('new and restored drafts reject mixed or moving media without truncation',()=>{
  const photo={uri:'file.jpg'};
  checkWallDraft([],false);
  checkWallDraft([photo],false);
  for(const assets of [[photo,photo],[{uri:'a.GIF?x=1'}],[{uri:'blob:a',mimeType:'video/mp4'}]]) {
    assert.throws(()=>checkWallDraft(assets,false));
  }
  assert.throws(()=>checkWallDraft([],true));
});
test('encoder caps longest edge and bytes and never returns an invalid fallback',async()=>{
  const edges=[];
  const result=await encodeWallPhoto(async edge=>{
    edges.push(edge);
    return {height:edge,width:400,sizeBytes:edge===960?102401:102400};
  });
  assert.deepEqual(edges,[960,768]);
  assert.equal(result.sizeBytes,102400);
  for(const fields of [{height:961},{sizeBytes:0},{sizeBytes:102401},{width:NaN}]) {
    let calls=0;
    await assert.rejects(encodeWallPhoto(async()=>{
      calls++;
      return {width:100,height:100,sizeBytes:100,...fields};
    }));
    assert.equal(calls,3);
  }
});
test('Wall navigation limits page and prefetch work per client',()=>{
  assert.equal(communityFirstPageLimit('normal'),12);
  assert.equal(communityFirstPageLimit('degraded'),8);
  assert.equal(communityPhotoPrefetchBudget('offline').burst,0);
  assert.deepEqual(communityPhotoPrefetchBudget('normal'),{concurrency:1,burst:3});
});
test('Connect bounds opening and older reads with cursor and probe intact',()=>{
  const source=stripTypeScriptTypes(readFileSync('src/lib/connectChatWindow.ts','utf8'))
    .replace(/^import .*$/gm,'').replace(/^export /gm,'');
  const plan=vm.runInNewContext(source+'\nconnectHistoryQueryPlan',{SCALE_LIMITS});
  assert.equal(plan(120).pageSize,48);
  assert.equal(plan(120).limit,49);
  const cursor={createdAt:'2026-12-01',id:'a'};
  const older=plan(SCALE_LIMITS.connectOlderPage,cursor);
  assert.equal(older.pageSize,32);
  assert.equal(older.before,cursor);
});

test('cold start and foreground badge reads coalesce without delaying writes or crossing accounts',()=>{
  const src=readFileSync('src/providers/NotificationProvider.tsx','utf8');
  const part=src.slice(src.indexOf('  let timer:',src.indexOf('BUKLOD_5K_SCALE')),src.indexOf('  const receivedSub='));
  let foreground, startup;
  const timers=[];
  let reads=0;
  const accountKeyRef={current:'a'};
  const env={
    accountKeyRef,accountKey:'a',countSequence:{current:0},
    refreshUnread:()=>reads++,
    InteractionManager:{runAfterInteractions:fn=>{startup=fn;}},
    subscribeConnectRead:()=>{},
    AppState:{addEventListener:(_,fn)=>{foreground=fn;}},
    setTimeout:(fn,delay)=>timers.push({fn,delay}),
  };
  vm.runInNewContext(stripTypeScriptTypes(part),env);
  foreground('active');
  startup();
  foreground('active');
  assert.equal(timers.length,1);
  assert.ok(timers[0].delay>=150 && timers[0].delay<1000);
  timers.shift().fn();
  assert.equal(reads,1);
  accountKeyRef.current='b';
  foreground('active');
  assert.equal(timers.length,0);
  assert.match(src,/if\(error\)throw error;await refreshUnread\(\)/);
});
