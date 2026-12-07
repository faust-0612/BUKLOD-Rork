import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { drainConnectAccountOutbox } from '../src/lib/connectAccountOutboxDrain.mjs';
const fixture = (n=3) => {
  const rows = Array.from({length:n},(_,i)=>({context:{userId:'a',mode:'direct',containerId:'room'+i},row:{id:'id'+i,state:'queued'}}));
  const storage=new Map(rows.map(x=>[x.row.id,x.row]));
  const sent=[], receipts=[], failed=[], focused=new Set();
  let active=true, allowed=true;
  const deps={shouldContinue:()=>active,list:async()=>rows.filter(x=>storage.get(x.row.id)?.state==='queued'),isFocused:c=>focused.has(c.containerId),
    runRoom:async(c,fn)=>fn(),get:async(c,id)=>storage.get(id)??null,authorize:async()=>allowed,
    send:async(c,row)=>{sent.push(row.id);return {id:row.id,created_at:'now'};},remove:async(c,id)=>{storage.delete(id);},
    fail:async(c,row)=>{failed.push(row.id);storage.set(row.id,{...row,state:'failed'});},onResult:(c,id,receipt)=>receipts.push([id,!!receipt])};
  return {rows,storage,sent,receipts,failed,focused,deps,stop:()=>{active=false;},deny:()=>{allowed=false;}};
};
test('drains unopened conversations and skips focused room',async()=>{
  const f=fixture();f.focused.add('room1');
  assert.equal(await drainConnectAccountOutbox(f.deps),false);
  assert.deepEqual(f.sent,['id0','id2']);assert.equal(f.storage.get('id1').state,'queued');
  assert.deepEqual(f.receipts,[['id0',true],['id2',true]]);
});
test('authorization failure stops a large batch without spinning',async()=>{
  const f=fixture(30);f.deny();assert.equal(await drainConnectAccountOutbox(f.deps),false);assert.equal(f.sent.length,0);assert.equal(f.storage.size,30);
});
test('bounded work continues on next wake',async()=>{
  const f=fixture(25);assert.equal(await drainConnectAccountOutbox(f.deps),true);assert.equal(f.sent.length,20);
  assert.equal(await drainConnectAccountOutbox(f.deps),false);assert.equal(f.sent.length,25);assert.equal(f.storage.size,0);
});
test('offline failure preserves queued UUID; connected failure remains manually retryable',async()=>{
  const f=fixture(1);f.deps.send=async()=>{f.stop();throw Error('network');};
  await drainConnectAccountOutbox(f.deps);assert.equal(f.storage.get('id0').state,'queued');assert.equal(f.failed.length,0);
  const g=fixture(1);g.deps.send=async()=>{throw Error('rejected');};await drainConnectAccountOutbox(g.deps);
  assert.equal(g.storage.get('id0').state,'failed');assert.deepEqual(g.receipts,[['id0',false]]);
});
test('rechecks room focus after authorization and skips rows removed before lock',async()=>{
  const f=fixture(2);f.storage.delete('id0');f.deps.authorize=async c=>{f.focused.add(c.containerId);return true;};
  await drainConnectAccountOutbox(f.deps);assert.equal(f.sent.length,0);
});
test('standalone root, shared drain lock, scoped cache and inbox guard are wired',()=>{
  const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
  const root=read('src/components/BuklodConnectStandaloneRoot.tsx');
  const thread=read('src/components/BuklodConnectThread.tsx');
  const inbox=read('src/app/(tabs)/messages.tsx');
  const outbox=read('src/lib/connectTextOutbox.ts');
  assert.match(root,/<ConnectStandaloneOutboxRecovery \/>/);
  assert.match(thread,/runConnectTextOutboxDrain\(outboxContext, async/);
  assert.match(thread,/focusConnectOutboxRoom/);
  assert.match(thread,/localAuthIdRef.current !== context.userId/);
  assert.match(thread,/rows.length - 240/);
  assert.match(inbox,/inboxCacheOwner !== connectContext/);
  assert.match(outbox,/listConnectAccountOutbox/);
  assert.match(outbox,/key.startsWith\(base\)/);
});

test('offline thread does not wait for remote requests; media signing bounded and session guarded',()=>{
  const s=readFileSync(new URL('../src/components/BuklodConnectThread.tsx',import.meta.url),'utf8');
  assert.match(s,/if \(isBuklodConnectStandalone && !online\) return;\s*void load\(\)/);
  assert.match(s,/!offlineHydrated\) return;\s*initialLoadSettledRef.current = true;\s*scheduleInitialAnchor\(true\)/);
  assert.match(s,/latestVisibleConnectReadReceipt\(/);
  assert.match(s,/if\(!onlineRef.current\)\{void persist\(\);return;\}/);
  assert.match(s,/if \(existing\) return existing;/);
  assert.match(s,/attachmentSigningRef.current.size >= 4/);
  assert.match(s,/attachmentSigningRef.current !== signingMap/);
  assert.match(s,/30_000/);
});
